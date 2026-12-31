begin;

alter table public.repositories
  add column github_repository_id bigint;

alter table public.repositories
  add constraint repositories_github_repository_id_check
  check (github_repository_id is null or github_repository_id > 0);

alter table public.repositories
  add constraint repositories_github_repository_id_key
  unique (github_repository_id);

comment on column public.repositories.github_repository_id is
  'The immutable numeric GitHub repository identity, verified by github-connect.';

drop policy repositories_insert on public.repositories;
create policy repositories_insert on public.repositories
  for insert to authenticated
  with check (
    public.can_write_project(project_id, organization_id)
    and provider <> 'github'
  );

drop policy repositories_update on public.repositories;
create policy repositories_update on public.repositories
  for update to authenticated
  using (
    public.can_write_project(project_id, organization_id)
    and provider <> 'github'
  )
  with check (
    public.can_write_project(project_id, organization_id)
    and provider <> 'github'
  );

commit;
