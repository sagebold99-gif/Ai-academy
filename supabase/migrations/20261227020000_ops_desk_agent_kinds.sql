/* Names and rules on the approval desk for the agents of step R4. Without a row they showed as "Agent work of a new kind",
   counted as critical and were chased every 4 hours. Nothing gains freedom: every level and ceiling is 'ask', and no draft
   is shown in Telegram, because these are written for or about one person, or are exam questions. */
do $$
begin
  perform set_config('ops.policy_migration', 'on', true);
  insert into ops.action_policy (position, action, label, level, ceiling, critical, on_phone, reminders) values
    (12, 'email.campaign',  'Newsletter to every subscriber',                'ask', 'ask', true,  false, 'critical'),
    (13, 'assessment.save', 'Drafted exam or quiz questions',                'ask', 'ask', true,  false, 'daily'),
    (24, 'safety.hold',     'Help message held as unsafe',                   'ask', 'ask', false, false, 'help'),
    (25, 'admissions.send', 'Course suggestions for a new sign-up',          'ask', 'ask', false, false, 'daily'),
    (26, 'instructor.send', 'Checklist email to an instructor',              'ask', 'ask', false, false, 'daily'),
    (27, 'grading.share',   'Suggested feedback and points for a submission', 'ask', 'ask', false, false, 'daily'),
    (28, 'community.reply', 'Drafted reply to a public comment',             'ask', 'ask', false, false, 'daily'),
    (29, 'owner.report',    'Report for you to read',                        'ask', 'ask', false, false, 'daily')
  on conflict (action) do nothing;
  perform set_config('ops.policy_migration', '', true);
end$$;
