// What a Workforce screen says after a save: the ?ok= and ?e= words the actions send back, in plain words.
// A word that is not here shows nothing, so a stray address never prints its own text on the page.

const ERRORS: Record<string, string> = {
  "not-ready": "Not saved: the database is not set up for this yet. Run supabase/migrations/0034_workforce.sql in Supabase, then try again.",
  busy: "Not saved: someone else changed this at the same moment. Try again.",
  save: "Not saved: the record could not be stored. Try again in a minute.",
  who: "Only HR, the owner and the tech master can change this.",
  manager: "Only the people who run Workforce can do this.",
  missing: "That record is not there any more. Reload the page.",
  // shifts and settings
  "shift-name": "Not saved: give the shift a name.",
  "shift-time": "Not saved: give the start and the end as HH:MM, for example 10:00, and not the same time.",
  "shift-days": "Not saved: pick at least one day of the week.",
  "shift-used": "Not removed: people are still on that shift. Move them to another shift first.",
  "shift-unknown": "Not saved: that shift does not exist any more.",
  employee: "Not saved: that employee is not on the payroll file.",
  number: "Not saved: give whole numbers in the allowed range.",
  criteria: "Not saved: keep at least one thing to score, with a name.",
  // consent and location
  consent: "Tick the box to agree, or leave the page: nothing is recorded without your agreement.",
  "phone-first": "Agree to location during your shifts first, above. Then turn it on for the closed app.",
  // meetings
  "meeting-title": "Not saved: give the meeting a title.",
  "meeting-time": "Not saved: give the day, the start time and a length between 5 minutes and 24 hours.",
  "meeting-host": "Not saved: pick the person who hosts it.",
  "meeting-link": "Not saved: the joining link must start with https://",
  "meeting-own": "Only the host of a meeting, or the people who run Workforce, can change it.",
  "recording-link": "Not added: give the link where the recording is kept. It must start with https://",
  "recording-consent": "Not added: confirm that everyone in the meeting was told it was being recorded.",
  "action-text": "Not saved: write what has to be done.",
  "action-none": "Every action item already has a task, or is ticked done.",
  "transcript-short": "Not read: paste the transcript of the meeting first, or choose its text file. A few lines are not enough to write up.",
  "ai-key": "The transcript is kept, but Gemini is not set up on this server (GEMINI_API_KEY), so nothing was written from it.",
  "ai-failed": "The transcript is kept, but the agents did not answer in a form that could be used. Press Read the transcript again to try once more.",
  // the task agents
  "plan-short": "Not planned: write what needs doing first, in a sentence or more.",
  "plan-key": "Not planned: Gemini is not set up on this server (GEMINI_API_KEY).",
  "plan-failed": "Not planned: the agents did not answer in a form that could be used. Press Plan and assign to try once more.",
  "plan-none": "The agents found no task in what you wrote. Say what has to be done, and by whom if you know.",
  "plan-pick": "Nothing was ticked, so no task was given.",
  "plan-owner": "No task was given: pick a person for each task you tick.",
  // tasks
  "task-comment": "Not added: write the comment first.",
  "task-link": "Not added: the link must start with https://",
  "task-who": "Only the people on a task, or the person who gave it, can add to it.",
  // payroll
  "pay-period": "Not saved: that payroll month is not stored. Upload its payroll file on HR first.",
  "pay-date": "Not saved: give the day the salary was paid, today or earlier.",
  "pay-none": "Nothing was ticked, so nothing changed.",
  // performance
  "review-scores": "Not saved: give at least one score from 1 to 5.",
  "review-own": "You cannot evaluate yourself.",
  // announcements
  "announce-text": "Not sent: give the announcement a title.",
  "announce-none": "Not sent: nobody matches that choice, or none of them has a login.",
};

const OKS: Record<string, string> = {
  saved: "Saved.",
  "shift-saved": "Shift saved.",
  "shift-removed": "Shift removed.",
  assigned: "Shift assignments saved.",
  settings: "Settings saved.",
  criteria: "Saved. New evaluations use these.",
  profile: "Profile saved.",
  agreed: "Thank you. Your location is used during your shift only, and you can take this back here at any time.",
  withdrawn: "Your agreement is taken back. Your location is no longer read.",
  erased: "Your agreement is taken back and the location history kept for you was deleted.",
  "phone-off": "Turned off. The app on your phone stops reading your location when it is closed.",
  "meeting-made": "Meeting scheduled. Everyone invited has an alert.",
  "meeting-saved": "Meeting saved.",
  "meeting-cancelled": "Meeting cancelled. Everyone invited has an alert.",
  "meeting-back": "Meeting put back.",
  notes: "Notes saved.",
  recording: "Recording added.",
  "recording-removed": "Recording removed.",
  action: "Action item added.",
  "action-task": "Task made from the action item. Its owner has an alert.",
  "action-tasks": "Tasks made from every open action item. Each owner has an alert.",
  "ai-read": "The agents read the transcript. Check the summary and the suggested action items below, correct who each one is for, then assign the tasks.",
  "ai-read-none": "The agents read the transcript and wrote the summary. They found nothing for anyone to do.",
  "ai-assigned": "The agents read the transcript and every task is assigned. Each owner has an alert.",
  "ai-assigned-some": "The agents read the transcript. The clear tasks are assigned and their owners have an alert; the rest are below for you to check and assign.",
  plan: "The agents planned the tasks below. Check each one, correct who it is for, then give the ticked tasks.",
  "plan-given": "Tasks given. Each person has an alert.",
  "plan-some": "Some tasks are given and their people have an alert. The rest are below: they need a person, or your check.",
  "plan-dropped": "Plan discarded. Nothing was given from it.",
  comment: "Comment added.",
  link: "Link added.",
  "pay-started": "Pay status sheet started: everyone on the file is Pending.",
  "pay-saved": "Pay status saved.",
  review: "Evaluation saved.",
  announced: "Announcement sent.",
  read: "Everything is marked as read.",
};

export const wfError = (code?: string) => (code ? ERRORS[code] || "" : "");
export const wfOk = (code?: string) => (code ? OKS[code] || "" : "");
