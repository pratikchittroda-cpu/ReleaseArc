begin;

-- The activity stream listens for new GitHub deliveries. Realtime applies the
-- existing delivery_objects_select policy to every subscriber.
do $$
begin
  if exists (select 1 from pg_catalog.pg_publication where pubname = 'supabase_realtime') then
    begin
      execute 'alter publication supabase_realtime add table public.delivery_objects';
    exception when duplicate_object then
      null;
    end;
  end if;
end;
$$;

-- delivery_objects keeps one row per webhook delivery. Health counts must use
-- only the newest row for each pull request, check, or environment; otherwise a
-- merged pull request stays "open" and a fixed check stays "failed" forever.
create or replace function public.get_project_delivery_summary(
  target_organization_id uuid,
  target_project_id uuid
)
returns table (
  github_delivery_count bigint,
  last_github_delivery_at timestamptz,
  open_pull_request_count bigint,
  failed_check_count bigint,
  failed_deployment_count bigint,
  recent_deliveries jsonb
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
  with scoped_deliveries as (
    select delivery.*
    from public.delivery_objects delivery
    where delivery.organization_id = target_organization_id
      and delivery.project_id = target_project_id
      and delivery.provider = 'github'
  ),
  current_pull_requests as (
    select distinct on (delivery.repository_id, delivery.metadata->>'number')
      delivery.status
    from scoped_deliveries delivery
    where delivery.kind = 'pull_request'
      and delivery.repository_id is not null
    order by delivery.repository_id, delivery.metadata->>'number',
      delivery.occurred_at desc, delivery.created_at desc
  ),
  current_checks as (
    select distinct on (delivery.repository_id, delivery.metadata->>'name', delivery.ref)
      delivery.status
    from scoped_deliveries delivery
    where delivery.kind = 'check_run'
      and delivery.repository_id is not null
    order by delivery.repository_id, delivery.metadata->>'name', delivery.ref,
      delivery.occurred_at desc, delivery.created_at desc
  ),
  current_deployments as (
    select distinct on (
      delivery.repository_id,
      coalesce(delivery.metadata->>'environment', delivery.ref)
    )
      delivery.status
    from scoped_deliveries delivery
    where delivery.kind = 'deployment'
      and delivery.repository_id is not null
      -- GitHub marks superseded deployments inactive; that is not a failure.
      and delivery.status is distinct from 'inactive'
    order by delivery.repository_id,
      coalesce(delivery.metadata->>'environment', delivery.ref),
      delivery.occurred_at desc, delivery.created_at desc
  ),
  recent as (
    select delivery.*
    from scoped_deliveries delivery
    order by delivery.occurred_at desc, delivery.created_at desc
    limit 8
  )
  select
    (select count(*)::bigint from scoped_deliveries),
    (select max(delivery.occurred_at) from scoped_deliveries delivery),
    (
      select count(*)::bigint
      from current_pull_requests pull_request
      where pull_request.status is distinct from 'closed'
        and pull_request.status is distinct from 'merged'
    ),
    (
      select count(*)::bigint
      from current_checks check_run
      where check_run.status in ('failure', 'failed', 'cancelled', 'timed_out', 'action_required')
    ),
    (
      select count(*)::bigint
      from current_deployments deployment
      where deployment.status in ('failure', 'error')
    ),
    coalesce(
      (
        select jsonb_agg(
          jsonb_build_object(
            'action', recent_delivery.action,
            'actor_login', recent_delivery.actor_login,
            'id', recent_delivery.id,
            'kind', recent_delivery.kind,
            'occurred_at', recent_delivery.occurred_at,
            'ref', recent_delivery.ref,
            'status', recent_delivery.status,
            'task_keys', recent_delivery.task_keys,
            'url', recent_delivery.url
          )
          order by recent_delivery.occurred_at desc, recent_delivery.created_at desc
        )
        from recent recent_delivery
      ),
      '[]'::jsonb
    );
end;
$$;

revoke execute on function public.get_project_delivery_summary(uuid, uuid) from public;
grant execute on function public.get_project_delivery_summary(uuid, uuid)
  to authenticated, service_role;

commit;
