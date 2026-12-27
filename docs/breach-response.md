# If data leaks: what to do

Print this and keep it. The person in charge is the owner, unless you name someone else here: ____________

## In the first hour
1. **Stop it.** Lost phone or shared PIN: set a new PIN in Team, which logs that person out everywhere. Server or
   key problem: change `SESSION_SECRET` (logs everyone out) and every API key.
2. **Write down** what happened, when it started, when you noticed, whose data, and what you did. Delete no logs.

## Within 6 hours
Report the cyber incident to **CERT-In** (cert-in.org.in). Its 2022 directions set a 6-hour limit from noticing.
Check on their site which incidents count and the current address to write to.

## As soon as you can, the same day if possible
Tell every affected person, in plain words. Use this text:

> On [date] some of your details in our app may have been seen by someone who should not have them. This includes
> [name / number / location / earnings]. We have [what you did]. You can [change your PIN / watch for odd calls /
> ask us to erase your details]. Questions: [name, number].

## Data Protection Board of India
From 13 May 2027 (18 months after the DPDP Rules were published) you must tell the Board **without delay**, and send a
full report **within 72 hours** of noticing: what happened, how many people, the cause, what you fixed, and that you
told the people affected. There is no "too small to report" limit in the summaries we read.

## Afterwards
Fix the cause, test the fix, and write down what would have prevented it.
