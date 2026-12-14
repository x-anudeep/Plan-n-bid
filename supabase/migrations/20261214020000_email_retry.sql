-- Admin email dashboard: put failed emails back in the queue.
-- claim_emails() retries failed rows only while attempts < 5; this resets attempts so the
-- next send-emails run (webhook, schedule, or the admin's "Retry failed" button) picks them up.

create function public.retry_failed_emails()
returns int language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not public.is_admin() then raise exception 'admins only' using errcode = '42501'; end if;
  update public.email_outbox set status = 'pending', attempts = 0 where status = 'failed';
  get diagnostics n = row_count;
  return n;
end $$;

revoke execute on function public.retry_failed_emails() from public, anon;
grant execute on function public.retry_failed_emails() to authenticated;
