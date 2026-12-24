-- Bug B28 (functional test round 2): a holding reply ("the team is looking into it") marked the ticket "Answered".
--
-- The Help desk sets confident = false when its notes don't cover the request, and its reply then only says the team
-- is looking into it. Approving such a reply now sends it and saves it on the ticket, but the ticket stays open, so it
-- stays in Admin > Help and the inbox until a person answers it. The learner sees the holding reply on their Help page
-- and gets a "we're looking into it" email, not "we've answered".

create or replace function ops.apply_outward(_task bigint, _edited jsonb)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  _t ops.tasks;
  _reply text;
  _r record;
  _effect text;
  _out jsonb;
  _holding boolean;
begin
  select * into _t from ops.tasks where id = _task;
  if _t.type = 'support.send' then
    _reply := btrim(coalesce(nullif(_edited ->> 'reply', ''), _t.input ->> 'reply', ''));
    if char_length(_reply) not between 2 and 4000 then
      raise exception 'The reply must be 2 to 4,000 characters.' using errcode = '22023';
    end if;
    -- A person may have answered or closed the ticket from Admin > Help while this draft waited.
    if exists (select 1 from ops.tickets k where k.id = (_t.input ->> 'ticket_id')::uuid and k.status <> 'open') then
      raise exception 'A person already answered or closed this ticket. Reject this draft.' using errcode = '55000';
    end if;
    -- The Help desk marks a reply it couldn't answer from its notes as not confident: that's a holding reply.
    _holding := (_t.input ->> 'confident') = 'false';
    update ops.tickets
       set answer = _reply,
           status = case when _holding then 'open' else 'answered' end,
           answered_at = case when _holding then null else now() end,
           updated_at = now(),
           category = coalesce(category, _t.input ->> 'category')
     where id = (_t.input ->> 'ticket_id')::uuid
    returning user_id, subject into _r;
    if _r.user_id is null then
      raise exception 'The ticket no longer exists.' using errcode = 'P0002';
    end if;
    if to_regprocedure('notify.enqueue(text,text,text,text,text,jsonb)') is not null then
      perform notify.enqueue(case when _holding then 'help-holding:' else 'help-answered:' end || (_t.input ->> 'ticket_id'),
                             'ops.help_answered', 'email', p.email,
                             case when _holding then 'help_holding' else 'help_answered' end,
                             jsonb_build_object('fullName', p.full_name, 'subject', _r.subject))
         from public.profiles p where p.id = _r.user_id and p.email is not null;
    end if;
    return jsonb_build_object('reply_sent', _reply, 'holding', _holding,
                              'edited', _reply is distinct from btrim(coalesce(_t.input ->> 'reply', '')));
  end if;
  -- Every other outward type names its effect function in ops.task_types.effect (one per type, defined with the type).
  select y.effect into _effect from ops.task_types y where y.key = _t.type;
  if _effect is not null then
    execute format('select ops.%I($1, $2)', _effect) into _out using _task, _edited;
    return coalesce(_out, '{}'::jsonb);
  end if;
  raise exception 'no effect is defined for %', _t.type using errcode = '22023';
end$$;

-- The learner sees a holding reply on an open ticket too.
create or replace function public.help_my_tickets()
returns table (id uuid, subject text, body text, status text, answer text, answered_at timestamptz, created_at timestamptz)
language sql stable security definer
set search_path = ''
as $$
  select t.id, t.subject, t.body, t.status, t.answer, t.answered_at, t.created_at
    from ops.tickets t
   where t.user_id = auth.uid()
   order by t.created_at desc
   limit 30;
$$;

revoke execute on function ops.apply_outward(bigint, jsonb) from public, anon, authenticated;
