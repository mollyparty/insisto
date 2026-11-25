# Insisto iPhone checks

**Milestone 1 passed on Claudio’s report.** Both diagnostic alerts reached his locked iPhone 14 Pro. After the first alert in the cancellation run, he canceled the follow-up and it did not appear. The reported device setup was iOS 27.0 and Expo Go 58.0.5. Actual arrival times, Focus state and other settings were unspecified.

**Original task workflow:** Claudio subsequently reported passing both headline delivery/routing and early-completion runs twice on the locked iPhone. Other checks below retain their individual evidence requirements. The earlier notification harness is under **More options → Notification diagnostics**. Its **Reset test** clears only its own pending requests.

## Revised Milestone 1 · Chemistry checklist

**Device status: unverified.** These runs use new template tasks. Existing chemistry tasks keep their original behavior.

1. Open **Today → Add task → Use Chemistry checklist**. Enable **Follow up if still open** and **Short test timing**, then **Save reminder**. Use a fresh task for each run. The first reminder is due about 30 seconds after Save. The original follow-up is due about 90 seconds after Save.
2. Open **More options → Scheduled requests**. Find the Chemistry follow-up whose body is **Next: Review chapter 4 notes**. Screenshot its task ID, request ID, and **Due UTC**, then go Home and lock. Keep enough time for this initial inspection.
3. **Run A.** Tap the first alert from the locked phone. In that task's detail, check **Review chapter 4 notes**. Go back to Today and inspect Scheduled requests. Exactly one follow-up for that task should read **Next: Do five practice problems**, with the original request ID and identical Due UTC. Relock before that time. Record when the follow-up actually appeared and whether it appeared once. Tap it and verify the same task shows chapter 4 checked and the other two steps unchecked. Mark it done after recording the result.
4. **Run B.** First create an ordinary task, e.g. **Pack bag**, with a normal reminder several minutes ahead. Record its request IDs. Repeat steps 1–3 with fresh Chemistry up through the queue check. Return to the new Chemistry detail and tap **Mark done** before its recorded Due UTC. Verify completion on Today. Inspect the queue again: that task has no pending requests; Pack bag retains its original IDs and due times. Relock before the Chemistry deadline and observe until at least **15 seconds past it**.

Report the before/after IDs, exact bodies and Due UTC (screenshots work), first-alert tap destination, Run A arrival time/count and saved progress, and Run B cancellation/quiet window and unrelated-task result. If a request vanishes near its due time, the update cannot be confirmed, or the phone was unlocked at the deadline, mark that attempt unverified and repeat with a fresh task. **Refresh requests** reads iOS state. **Retry reminders** is a separate action; record the first observation before using it.

## Open the app

Open the existing Insisto project in Expo Go with the laptop and phone on the same LAN. If the project was left on an older screen, reload it from Expo Go. To restart the development server on the laptop, run the following in PowerShell and scan its QR code with the iPhone Camera.

```powershell
cd 'C:\Users\PC\Documents\Projects\Insisto\mobile'
npm.cmd start -- --port 8081
```

Today should offer **Add task**. For timed checks, note your Focus, Scheduled Summary and Expo Go Lock Screen settings. First enable notifications for the delivery tests. Keep Metro available for the cold-launch check.

## Two headline runs

Start **each** run with a fresh task. Tap **Add task**, enter **Study for chemistry**, enter **Review chapter 4 notes** for First step, and turn on **Follow up if still open** and **Short test timing**. Tap **Save reminder**. Short timing starts the first alert about 30 seconds after Save. The follow-up is due 60 seconds after the first. The regular follow-up interval is 30 minutes.

| Run | On the phone | Evidence to report |
|---|---|---|
| A · leave open | Go Home and lock immediately. Leave the task open through both alerts. Tap the follow-up. | Both alerts visible on the locked phone. Correct chemistry detail and first step. **Next scheduled alert** is absent after the second. |
| B · early Done | Go Home and lock. Tap the first alert. In Detail, confirm the next alert is the follow-up and note its time. Tap **Mark done**. On Today, check the completed card and queue-confirmation message, then relock. Watch until at least 15 seconds after the original follow-up time. | Correct task opened, completion visible without alert times, follow-up removed from the queue, and phone stayed quiet. |

Run **A twice** and **B twice** with fresh entries. After each A, mark its task done before starting the next run. On each B, if completion reports that cleanup needs verification, record that result and use **Retry reminders**. Repeat any run where the phone was foregrounded at the due time or the alert identity was unclear.

## Additional checks

| Check | Steps and expected result |
|---|---|
| Independent controls and two tasks | Create **Pack bag** with Important on and Follow up off. Set a normal reminder several minutes ahead. Create **Read notes** with Important off and Follow up on. In **Today → More options → Scheduled requests**, count one Pack bag request and two Read notes requests. Note the Pack bag ID. Complete Read notes. Refresh requests and confirm the same Pack bag ID remains, with no Read notes IDs. |
| Edit replacement and persistence | Create a task several minutes ahead and note its IDs from **Scheduled requests**. Open its card → **Edit task**. Change the title or reminder time and save. Refresh requests. Only the replacement IDs and times should remain for this task. Close and reopen the project. Its edits and the earlier completed tasks should persist. A priority-only edit may keep its IDs. |
| Cold-launch tap | Create a fresh short-timing task. Go Home, close Expo Go from the app switcher, lock, then tap the first delivered alert. Keep the laptop server running. Record which screen opens first after loading and whether its task is correct. If Expo Go opens its launcher or shows an error, record that result. |
| Edit after the first alert | Open a short-timing task from the first alert. Change just the first step and save before the follow-up. The original time should be accepted. Only the future follow-up should remain, with the updated step. |
| Not now and denial | This path needs a genuinely undecided native permission. Save a task and choose **Not now** on Insisto’s setup screen. Today should retain it with **Notifications off**. Tap **Enable notifications** on Today, deny the native prompt, and verify the task still exists with **Open iOS Settings** available. If this Expo Go installation already has a permission decision from Milestone 1, record the first-prompt path as unverified until an undecided installation is available. |
| Recovery after an elapsed first time | With Expo Go alerts switched off in iOS Settings, return to Insisto and save a short-timing task with follow-up on. Confirm it is saved with no queued alerts. About 40 seconds after Save, turn alerts back on in Settings and return promptly to Insisto. Only the future follow-up should appear in Scheduled requests. Restore your original notification settings after testing. |

For each run, send the run label, alerts seen while locked, tap destination, queue result, and anything unexpected. A queue entry confirms scheduling. Only the phone can confirm presentation.
