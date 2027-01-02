begin;

-- 1. Pull requests that nobody has reviewed yet -----------------------------

-- Callers only see rows that the delivery_objects policy lets them read.
create function public.project_review_queue(target_project_id uuid)
returns table (
  repository_id uuid,
  pull_request_number integer,
  title text,
  url text,
  branch text,
  author text,
  waiting_since timestamptz
)
language sql
stable
security invoker
set search_path = public
as $$
  with events as (
    select
      delivery.*,
      (delivery.metadata->>'number')::integer as pr_number
    from public.delivery_objects delivery
    where delivery.project_id = target_project_id
      and delivery.provider = 'github'
      and delivery.kind in ('pull_request', 'review')
      -- A disconnected repository no longer reports merges.
      and delivery.repository_id is not null
      and delivery.metadata->>'number' ~ '^[0-9]{1,9}$'
  ),
  newest as (
    select distinct on (event.repository_id, event.pr_number) event.*
    from events event
    where event.kind = 'pull_request'
    order by event.repository_id, event.pr_number,
      event.occurred_at desc, event.created_at desc
  ),
  history as (
    select
      event.repository_id,
      event.pr_number,
      min(event.occurred_at) as first_seen,
      max(event.occurred_at) filter (
        where event.action in ('ready_for_review', 'reopened')
      ) as ready_at,
      (array_agg(event.actor_login order by event.occurred_at)
        filter (where event.action = 'opened'))[1] as opened_by
    from events event
    where event.kind = 'pull_request'
    group by event.repository_id, event.pr_number
  ),
  open_pull_requests as (
    select
      newest.repository_id,
      newest.pr_number,
      newest.metadata->>'title' as title,
      newest.url,
      newest.ref as branch,
      coalesce(newest.metadata->>'author', history.opened_by) as author,
      coalesce(
        history.ready_at,
        (newest.metadata->>'created_at')::timestamptz,
        history.first_seen
      ) as waiting_since
    from newest
    join history
      on history.repository_id = newest.repository_id
     and history.pr_number = newest.pr_number
    where newest.status is distinct from 'merged'
      and newest.status is distinct from 'closed'
      and newest.metadata->>'draft' is distinct from 'true'
  )
  select
    pull_request.repository_id,
    pull_request.pr_number,
    pull_request.title,
    pull_request.url,
    pull_request.branch,
    pull_request.author,
    pull_request.waiting_since
  from open_pull_requests pull_request
  where not exists (
    select 1
    from events review
    where review.kind = 'review'
      and review.repository_id = pull_request.repository_id
      and review.pr_number = pull_request.pr_number
      -- The author's own comments and bots are not a review.
      and review.actor_login is distinct from pull_request.author
      and coalesce(review.actor_login, '') not like '%[bot]'
  )
  order by pull_request.waiting_since, pull_request.pr_number;
$$;

revoke execute on function public.project_review_queue(uuid) from public, anon;
grant execute on function public.project_review_queue(uuid)
  to authenticated, service_role;

-- 2. Pull requests move their tasks -----------------------------------------

alter table public.projects
  add column auto_move_tasks boolean not null default true;

comment on column public.projects.auto_move_tasks is
  'Opening a pull request moves its task to In review; merging completes it.';

create function public.move_task_for_pull_request()
returns trigger
language plpgsql
security definer
set search_path = public, auth, extensions
as $$
declare
  delivery public.delivery_objects;
  task public.tasks;
  task_key text;
  next_status text;
  previous_context text := current_setting('projectpulse.task_change', true);
begin
  select * into delivery
  from public.delivery_objects
  where id = new.delivery_object_id;
  -- Imported history uses its own action, so it never moves a task.
  if delivery.kind is distinct from 'pull_request'
    or delivery.action not in ('opened', 'reopened', 'ready_for_review', 'closed') then
    return new;
  end if;

  select * into task from public.tasks where id = new.task_id;
  select project.project_key || '-' || task.task_number into task_key
  from public.projects project
  where project.id = new.project_id and project.auto_move_tasks;
  if task_key is null or task.archived_at is not null then
    return new;
  end if;

  -- A description may only mention a task. The title or branch must name it.
  if concat_ws(' ', delivery.metadata->>'title', delivery.ref)
    !~* ('(^|[^a-z0-9])' || task_key || '([^0-9]|$)') then
    return new;
  end if;

  if delivery.action <> 'closed' then
    if delivery.status = 'open'
      and delivery.metadata->>'draft' is distinct from 'true'
      and task.status in ('backlog', 'planned', 'in_progress', 'changes_requested') then
      next_status := 'in_review';
    end if;
  elsif delivery.status = 'merged'
    and task.status not in ('completed', 'canceled')
    -- Merging into another feature branch does not finish the work.
    and delivery.metadata->>'base' = (
      select repository.default_branch
      from public.repositories repository
      where repository.id = delivery.repository_id
    )
    -- Another open pull request for the same task keeps it open.
    and not exists (
      select 1
      from (
        select distinct on (other.metadata->>'number') other.status
        from public.delivery_task_links link
        join public.delivery_objects other on other.id = link.delivery_object_id
        where link.task_id = new.task_id
          and other.kind = 'pull_request'
          and other.repository_id = delivery.repository_id
          and other.metadata->>'number' <> delivery.metadata->>'number'
        order by other.metadata->>'number', other.occurred_at desc, other.created_at desc
      ) newest
      where newest.status is distinct from 'merged'
        and newest.status is distinct from 'closed'
    ) then
    next_status := 'completed';
  end if;

  if next_status is null or not exists (
    select 1
    from public.project_workflow_statuses workflow
    where workflow.project_id = new.project_id
      and workflow.status = next_status
  ) then
    return new;
  end if;

  begin
    perform set_config('projectpulse.task_change', jsonb_build_object(
      'source', 'github',
      'reason', format('Pull request #%s was %s', delivery.metadata->>'number',
        case when next_status = 'completed' then 'merged' else 'opened' end)
    )::text, true);
    update public.tasks set status = next_status where id = new.task_id;
  exception when others then
    -- For example, a task in a completed cycle is locked. Keep the GitHub event.
    raise warning 'Task % was not moved: %', new.task_id, sqlerrm;
  end;
  perform set_config('projectpulse.task_change', coalesce(previous_context, ''), true);
  return new;
end;
$$;

revoke execute on function public.move_task_for_pull_request()
  from public, anon, authenticated, service_role;

create trigger delivery_task_links_move_task
  after insert on public.delivery_task_links
  for each row execute function public.move_task_for_pull_request();

-- 3. Slack alerts -----------------------------------------------------------

-- The webhook URL is a secret: anyone who has it can post to the channel. No
-- client role can read this table; the functions below never return the URL.
create table public.slack_alerts (
  project_id uuid primary key,
  organization_id uuid not null,
  webhook_url text not null
    check (webhook_url ~ '^https://hooks\.slack\.com/services/[A-Za-z0-9]+/[A-Za-z0-9]+/[A-Za-z0-9]+$'),
  stuck_after_hours integer not null default 24
    check (stuck_after_hours between 1 and 336),
  weekly_summary boolean not null default true,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  foreign key (project_id, organization_id)
    references public.projects(id, organization_id) on delete cascade
);

-- One alert for each wait. A reopened pull request starts a new wait.
create table public.slack_alert_log (
  project_id uuid not null references public.slack_alerts(project_id) on delete cascade,
  repository_id uuid not null,
  pull_request_number integer not null,
  waiting_since timestamptz not null,
  sent_at timestamptz not null default timezone('utc', now()),
  primary key (project_id, repository_id, pull_request_number, waiting_since)
);

alter table public.slack_alerts enable row level security;
alter table public.slack_alert_log enable row level security;
revoke all on public.slack_alerts, public.slack_alert_log from anon, authenticated;

create function public.slack_text(value text)
returns text
language sql
immutable
set search_path = pg_catalog
as $$
  select replace(replace(replace(coalesce(value, ''), '&', '&amp;'), '<', '&lt;'), '>', '&gt;');
$$;

create function public.slack_pull_request(number integer, title text, url text)
returns text
language sql
immutable
set search_path = public
as $$
  select case
    when url ~ '^https://[^\s<>|]+$'
      then format('<%s|#%s %s>', url, number, public.slack_text(title))
    else format('#%s %s', number, public.slack_text(title))
  end;
$$;

create function public.waiting_text(since timestamptz)
returns text
language sql
stable
set search_path = pg_catalog
as $$
  select case
    when hours < 1 then 'less than an hour'
    when hours = 1 then '1 hour'
    when hours < 48 then hours || ' hours'
    else hours / 24 || ' days'
  end
  from (select greatest(0, floor(extract(epoch from now() - since) / 3600))::integer as hours) age;
$$;

create function public.post_to_slack(webhook_url text, message text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  perform net.http_post(
    url := webhook_url,
    body := jsonb_build_object('text', message, 'unfurl_links', false)
  );
end;
$$;

create function public.send_slack_alerts()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  setting record;
  lines text;
  sent integer := 0;
begin
  for setting in
    select alert.*, project.name
    from public.slack_alerts alert
    join public.projects project on project.id = alert.project_id
    where project.archived_at is null
  loop
    with stuck as (
      select queue.*
      from public.project_review_queue(setting.project_id) queue
      where queue.waiting_since <= now() - make_interval(hours => setting.stuck_after_hours)
        and not exists (
          select 1
          from public.slack_alert_log log
          where log.project_id = setting.project_id
            and log.repository_id = queue.repository_id
            and log.pull_request_number = queue.pull_request_number
            and log.waiting_since = queue.waiting_since
        )
      order by queue.waiting_since
      limit 10
    ),
    logged as (
      insert into public.slack_alert_log
        (project_id, repository_id, pull_request_number, waiting_since)
      select setting.project_id, stuck.repository_id, stuck.pull_request_number, stuck.waiting_since
      from stuck
      on conflict do nothing
    )
    select string_agg(
      '• ' || public.slack_pull_request(stuck.pull_request_number, stuck.title, stuck.url)
        || ' has waited ' || public.waiting_text(stuck.waiting_since),
      E'\n' order by stuck.waiting_since
    )
    into lines
    from stuck;

    if lines is not null then
      perform public.post_to_slack(
        setting.webhook_url,
        '*' || public.slack_text(setting.name) || E'*: waiting for a review\n' || lines
      );
      sent := sent + 1;
    end if;
  end loop;
  return sent;
end;
$$;

create function public.send_slack_weekly_summary()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  setting record;
  merged_count bigint;
  release_count bigint;
  waiting_count bigint;
  oldest record;
  sent integer := 0;
begin
  for setting in
    select alert.*, project.name
    from public.slack_alerts alert
    join public.projects project on project.id = alert.project_id
    where project.archived_at is null and alert.weekly_summary
  loop
    select
      count(distinct (delivery.repository_id, delivery.metadata->>'number'))
        filter (where delivery.kind = 'pull_request'),
      count(distinct delivery.ref) filter (where delivery.kind = 'release')
    into merged_count, release_count
    from public.delivery_objects delivery
    where delivery.project_id = setting.project_id
      and (
        (
          delivery.kind = 'pull_request'
          and delivery.status = 'merged'
          -- Later edits of an old pull request also have the merged status.
          and coalesce((delivery.metadata->>'merged_at')::timestamptz, delivery.occurred_at)
            > now() - interval '7 days'
        )
        or (delivery.kind = 'release' and delivery.occurred_at > now() - interval '7 days')
      );

    select count(*) into waiting_count
    from public.project_review_queue(setting.project_id);
    select * into oldest
    from public.project_review_queue(setting.project_id)
    limit 1;

    perform public.post_to_slack(
      setting.webhook_url,
      concat_ws(E'\n',
        '*' || public.slack_text(setting.name) || '*: last 7 days',
        '• Pull requests merged: ' || merged_count,
        '• Releases: ' || release_count,
        '• Waiting for a review: ' || waiting_count,
        case when waiting_count > 0 then
          '• Longest wait: '
            || public.slack_pull_request(oldest.pull_request_number, oldest.title, oldest.url)
            || ', ' || public.waiting_text(oldest.waiting_since)
        end
      )
    );
    sent := sent + 1;
  end loop;
  return sent;
end;
$$;

create function public.get_slack_alerts(
  target_organization_id uuid,
  target_project_id uuid
)
returns table (stuck_after_hours integer, weekly_summary boolean)
language plpgsql
stable
security definer
set search_path = public, auth
as $$
begin
  if not public.can_access_project(target_project_id, target_organization_id) then
    raise exception using errcode = '42501', message = 'Project access is required';
  end if;
  return query
  select alert.stuck_after_hours, alert.weekly_summary
  from public.slack_alerts alert
  where alert.project_id = target_project_id
    and alert.organization_id = target_organization_id;
end;
$$;

create function public.save_slack_alerts(
  target_organization_id uuid,
  target_project_id uuid,
  new_webhook_url text,
  new_stuck_after_hours integer,
  new_weekly_summary boolean
)
returns void
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  entered_url text := nullif(trim(new_webhook_url), '');
begin
  if not public.has_org_role(target_organization_id, array['owner', 'admin']) then
    raise exception using errcode = '42501', message = 'Only owners and admins can change Slack alerts';
  end if;
  if entered_url is null then
    update public.slack_alerts
    set stuck_after_hours = new_stuck_after_hours,
        weekly_summary = new_weekly_summary,
        updated_at = timezone('utc', now())
    where project_id = target_project_id
      and organization_id = target_organization_id;
    if not found then
      raise exception using errcode = '22023', message = 'Enter a Slack webhook URL first';
    end if;
    return;
  end if;
  insert into public.slack_alerts
    (project_id, organization_id, webhook_url, stuck_after_hours, weekly_summary)
  values (target_project_id, target_organization_id, entered_url,
    new_stuck_after_hours, new_weekly_summary)
  on conflict (project_id) do update set
    webhook_url = excluded.webhook_url,
    stuck_after_hours = excluded.stuck_after_hours,
    weekly_summary = excluded.weekly_summary,
    updated_at = timezone('utc', now())
  where slack_alerts.organization_id = target_organization_id;
end;
$$;

create function public.remove_slack_alerts(
  target_organization_id uuid,
  target_project_id uuid
)
returns void
language plpgsql
security definer
set search_path = public, auth
as $$
begin
  if not public.has_org_role(target_organization_id, array['owner', 'admin']) then
    raise exception using errcode = '42501', message = 'Only owners and admins can change Slack alerts';
  end if;
  delete from public.slack_alerts
  where project_id = target_project_id
    and organization_id = target_organization_id;
end;
$$;

create function public.send_slack_test(
  target_organization_id uuid,
  target_project_id uuid
)
returns void
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  setting record;
begin
  if not public.has_org_role(target_organization_id, array['owner', 'admin']) then
    raise exception using errcode = '42501', message = 'Only owners and admins can change Slack alerts';
  end if;
  select alert.webhook_url, project.name into setting
  from public.slack_alerts alert
  join public.projects project on project.id = alert.project_id
  where alert.project_id = target_project_id
    and alert.organization_id = target_organization_id;
  if not found then
    raise exception using errcode = '22023', message = 'Connect Slack first';
  end if;
  perform public.post_to_slack(
    setting.webhook_url,
    'ReleaseArc is connected to *' || public.slack_text(setting.name) || '*.'
  );
end;
$$;

revoke execute on function
  public.slack_text(text),
  public.slack_pull_request(integer, text, text),
  public.waiting_text(timestamptz),
  public.post_to_slack(text, text),
  public.send_slack_alerts(),
  public.send_slack_weekly_summary()
  from public, anon, authenticated, service_role;
revoke execute on function
  public.get_slack_alerts(uuid, uuid),
  public.save_slack_alerts(uuid, uuid, text, integer, boolean),
  public.remove_slack_alerts(uuid, uuid),
  public.send_slack_test(uuid, uuid)
  from public, anon;
grant execute on function
  public.get_slack_alerts(uuid, uuid),
  public.save_slack_alerts(uuid, uuid, text, integer, boolean),
  public.remove_slack_alerts(uuid, uuid),
  public.send_slack_test(uuid, uuid)
  to authenticated;

do $$
begin
  if (
    select count(*) from pg_catalog.pg_available_extensions
    where name in ('pg_cron', 'pg_net')
  ) = 2 then
    create extension if not exists pg_cron;
    create extension if not exists pg_net;
    perform cron.schedule('releasearc-slack-alerts', '*/15 * * * *',
      'select public.send_slack_alerts()');
    -- Mondays at 08:00 UTC.
    perform cron.schedule('releasearc-slack-weekly', '0 8 * * 1',
      'select public.send_slack_weekly_summary()');
  end if;
end;
$$;

-- 4. An import is not a webhook receipt -------------------------------------

create or replace function public.get_project_github_diagnostics(
  target_organization_id uuid,
  target_project_id uuid
)
returns table (
  github_repository_count bigint,
  failed_webhook_count bigint,
  last_webhook_received_at timestamptz,
  failed_webhooks jsonb
)
language plpgsql
stable
security invoker
set search_path = public, auth, extensions
as $$
begin
  if not public.can_access_project(target_project_id, target_organization_id) then
    raise exception 'Project access is required';
  end if;

  return query
  with scoped_repositories as (
    select repository.id
    from public.repositories repository
    where repository.organization_id = target_organization_id
      and repository.project_id = target_project_id
      and repository.provider = 'github'
  ),
  scoped_webhooks as (
    select webhook.*
    from public.webhook_events webhook
    join scoped_repositories repository on repository.id = webhook.repository_id
    where webhook.organization_id = target_organization_id
      and webhook.provider = 'github'
      and webhook.event_type <> 'import'
  ),
  recent_failures as (
    select webhook.*
    from scoped_webhooks webhook
    where webhook.processing_status = 'failed'
    order by webhook.received_at desc
    limit 5
  )
  select
    (select count(*)::bigint from scoped_repositories),
    count(*) filter (where webhook.processing_status = 'failed')::bigint,
    max(webhook.received_at),
    coalesce(
      (
        select jsonb_agg(
          jsonb_build_object(
            'event_type', failure.event_type,
            'processing_error', left(failure.processing_error, 240),
            'received_at', failure.received_at
          )
          order by failure.received_at desc
        )
        from recent_failures failure
      ),
      '[]'::jsonb
    )
  from scoped_webhooks webhook;
end;
$$;

commit;
