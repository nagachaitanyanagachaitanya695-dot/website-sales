# Data breach response (draft)

DRAFT for legal review. The timelines and who must be told come from the Digital Personal Data
Protection Act, 2023 and its rules. Check the current rules before using this.

## Who does what
- **Incident lead:** [name, role]. Decides the steps and signs the record.
- **Technical lead:** [name]. Stops the leak and keeps the evidence.
- **Contact for regulators and the public:** [name, email, phone].

## Steps
1. **Notice it.** Anyone who sees possible leaks (a lost phone, a shared login, a strange owner log-in,
   a message sent to the wrong number) tells the incident lead the same day.
2. **Stop it.** Change the owner PIN and session secret if a login may be exposed. Turn off the
   affected account. Remove public access to any shared link.
3. **Write it down.** Start a record: what happened, when it started and was found, which data and
   which people, and what has been done. The audit log in the app (`audit_log`) shows consents,
   withdrawals, opt-outs and erasures. Do not delete logs.
4. **Assess the risk** to the people affected: location, contact details, earnings, PINs.
5. **Tell the authorities and the people** the law requires, within the time it requires.
   [Insert the current deadlines and the Data Protection Board contact after legal review.]
6. **Fix the cause** and check the fix. Update the notice if the way data is used has changed.
7. **Review.** After the incident, note what would have stopped it, and update this document.

## Messages (drafts)
- To the people affected: what happened, what data, what we have done, what they can do (change
  their PIN, ask us to erase), and who to contact.
- To the owner: the same facts in plain words, and the steps taken so far.
