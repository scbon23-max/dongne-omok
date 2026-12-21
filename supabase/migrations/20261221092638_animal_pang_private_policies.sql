-- All client access flows through the credential-checked RPCs. Never grant direct table access.
create policy animal_pang_no_direct_runs on animal_private.runs as restrictive
  for all to public using(false) with check(false);
create policy animal_pang_no_direct_shares on animal_private.shares as restrictive
  for all to public using(false) with check(false);
