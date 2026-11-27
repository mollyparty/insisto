# Insisto iPhone checks

## Make this step smaller

Use a disposable task for the interaction check and a fresh task for each timed run. Record the full local commit, tester, iOS version, and Expo Go version with the results.

1. Add **Study for chemistry**. Focus **New step**, accept the three Chemistry suggestions, turn on **Important**, and save. From Today, open the task and tap **Make this step smaller**. Select the first-page suggestion, edit it, then tap **Cancel**. Check that the original label and reminder are intact. Open help again, edit a suggestion, and tap **Save step**. Return to Today and tap **Continue** immediately. Check the same task opens with the saved wording and its checkmarks intact. On a fresh edit, try **Undo** before leaving Detail.
2. Repeat with a long custom label, the keyboard open, larger text, Reduce Motion, and VoiceOver. Check whether the preview, Save, Cancel, and return focus are reachable. Rapidly open and cancel help. Ask a teammate, without coaching, “That next step feels too big. Make it something you’d actually start.” Record what they do, what they think Save changes, and whether they can tell when their reminder is due.
3. **Delivery.** Create fresh Chemistry with follow-up and **Short test timing** enabled. In **Today → More options → Scheduled requests**, capture the initial request and the follow-up’s body, Task ID, Request ID, and full Due UTC. Return to Chemistry, save the smaller wording well before the follow-up cutoff, then reopen the inspector. Require exactly one Chemistry follow-up with its revised body and identical IDs and Due UTC. The edit must leave a still-pending initial alone. Lock ahead of the follow-up and observe through its deadline plus 15 seconds. Count the revised alert and tap it to verify the task and wording. Record actual delivery separately from queue readback.
4. **Early Done.** Schedule an unrelated control reminder later than the observation window. Create fresh Chemistry with the same short timing and record the Chemistry follow-up’s exact Due UTC and both tasks’ IDs. Complete Chemistry before that deadline. Refresh the read-only inspector and confirm that Chemistry’s requests are gone while the control retains its ID and time. Relock through the original Chemistry deadline plus 15 seconds. Record the end of the quiet window and any alert actually seen.

## Use this checklist again

1. Save a smaller step on disposable Chemistry, check off that step, then mark the task done. Record the completed checklist and the current scheduled requests. Open completed Detail and tap **Use this checklist again**. The Add Task form should contain the saved title and edited labels. Change one label, tap **Cancel**, and compare the original checklist and queue.
2. Reopen reuse, personalize the title, choose a fresh reminder, and tap **Save** once. Open the new task. Compare its unchecked steps, new task and request IDs, and newly chosen reminder with the original. Reopen the completed source and check its original wording and checkmarks. Only the new task should have gained scheduled requests.

## Continue on Today

Compare `feature/continue-on-today` (port 8081) with the frozen `0b2cfb8` build (port 8084). Record the full commit and tester. The prior build was reported to look good on the iPhone; its appearance is the baseline for this check.

1. Keep another ordinary task open and a disposable completed task on Today. Add **Study for chemistry** with the three suggested steps and turn on **Important**. Open it, check **Review chapter 4 notes**, and go back to Today. Tap **Continue** immediately. Check the same Chemistry task opens with its first checkmark saved. Uncheck the notes step and return: the card should offer **Review chapter 4 notes** again.
2. Try tapping the title as well as **Continue**. With VoiceOver, check the card is one button and its title, next step and timing are readable. With larger type and Reduce Motion, try a long step, one completion, then several. Compare the gap below **Completed** with **Important**, scroll immediately on return, and reveal and close a completed row's Archive action.
3. Give a teammate the phone and ask them to pick up Chemistry and tell you when the next reminder is due, if one is queued. Record their actions and words. Use the **Saturday Chemistry demo** delivery and early completion runs below on the exact build selected for filming.

## Responsive progress rehearsal

Compare `feature/responsive-progress` (port 8081) with the frozen `e40e5e3` candidate (port 8083). Record the full commit and who operated the phone. Follow the two timed runs under **Saturday Chemistry demo** below.

- While composing, tap one suggestion twice quickly. Confirm one editable row, the accepted label beside the focused input, and a reachable Save button.
- Tap the first Chemistry checkbox. While the save is in flight the previous checkmark is authoritative; **Saving step…** may be too brief to see. Once accepted, look for **Do five practice problems** and compare the checklist and Done positions. When the queue confirms the replacement, the time beside **Reminder updated** should match the original deadline. Use the inspector for exact UTC and IDs.
- In a separate untimed task, undo a check, check all steps, and undo again. With notifications off, the checklist should still advance. Repeat with Reduce Motion, larger text, and VoiceOver. Listen for one next-step change and try an immediate tap or scroll on return to Today.
- In Early Done, compare the visible completion message to the inspector. Record actual lock-screen delivery or silence through the cutoff plus 15 seconds separately from the queue evidence. Ask a teammate what changed after checkoff and what happens next before explaining it.

## Chemistry polish comparison

Use the frozen demo at `87cab1a` for the baseline. For the candidate, record the full commit from the local `feature/chemistry-demo-polish` branch, the tester's name, iPhone model, iOS and Expo Go versions. Use separate rehearsal tasks for screenshots and timed alerts.

| Capture | Set up the same state on each build |
| --- | --- |
| Today | Make **Study for chemistry** Important, with three open steps. Include one ordinary task. Capture the compact logo, date, next action, timing and Add task in one frame. |
| Add task | Enter the Chemistry title and focus **New step**. Capture the actual keyboard, suggestions and Save. Add the notes suggestion once and confirm exactly one editable row. |
| Task Detail | Capture immediately before and after checking **Review chapter 4 notes**, at the same scroll position. Look for **Do five practice problems**, a checked first row and a reachable **Mark done**. |
| Completion | Mark done, capture Today, and open the completed task. Check the completion label and the tappable route to Archive. |

For accessibility, repeat the editor and Detail with larger text, then with VoiceOver and Reduce Motion. Check that labels wrap, controls remain reachable, the current step is identifiable, and a single checkoff does not produce repeated announcements on refresh. After Done, record where VoiceOver lands. Return to Today three times and try tapping or scrolling immediately on each return.

For the two timed checks, follow **Saturday Chemistry demo** below. Record the original and post-checkoff UTC deadlines, IDs, alert text, observed delivery or quiet window, and destination. Mark any unreadable or missed observation *unverified*.

Finally, hand a teammate the candidate. Ask “What would you do next?”, “Can you add one suggested step?” and, after a checkoff, “What changed?” Record their words and any assistance they needed.

## Today header and card retest

Use the QR code from the Insisto `mobile` Metro server. Reload that project in Expo Go once to check first paint. For subsequent checks, leave it running and navigate normally.

1. On first launch, look for the complete blue symbol on the left and the Insisto wordmark on the right. Check for a missing symbol, clipping, a white rectangle, or a delay between the two pieces. With VoiceOver on, the mark should have one name, “Insisto.”
2. From Today, visit **Add task → Cancel**, **an open task → Back to Today**, and **More options → Archived Tasks → Back to Today**. Repeat the circuit three times. Try a scroll or a tap as soon as Today appears on each return. Record which route, if any, delays the artwork or ignores input.
3. Open **Add task**, enter **Study for chemistry**, focus **New step**, and tap a suggestion. Save with **Important** enabled and a future reminder. Compare its open Today card and open Task Detail card with the cobalt **Add task** button. Ordinary tasks should still appear as rows. Keep one highlighted task open and complete three disposable tasks. Check that the recent completion and both older rows have a light surface, dark text, and a small green check beside **Completed**. On the same row, use **Actions** then **Close**, then swipe left and right. Watch the moving surface and corners. A full left swipe should only reveal the cobalt **Archive** action. Tap the row to compare its completed Detail, return to Today, reveal **Archive** again and tap it. Confirm the task appears in **Archived Tasks** and the open card stays cobalt. Repeat the reveal with Reduce Motion enabled.

## Saturday Chemistry demo

Start Metro from the repository root with `cd mobile` and `npm.cmd start -- --port 8081`. Connect both devices to the same Wi-Fi, scan the terminal QR code with Camera, and open Expo Go. Enable notifications before timing either run. Record Focus, Scheduled Summary, preview and Lock Screen settings.

1. **Compose a fresh Chemistry task.** From **Today → Add task**, type **Study for chemistry**, then focus **New step**. While the keyboard is open, tap **Review chapter 4 notes**, **Do five practice problems**, and **Review your mistakes** one at a time. Check that each tap adds only its own editable row, in order. Turn on **Important**, **Follow up if still open**, and **Short test timing**, then **Save reminder**. Check the top-left Insisto lockup and the cobalt card on Today. The first reminder is due about 30 seconds after Save and the follow-up 60 seconds after the first.
2. **Delivery run.** In **More options → Scheduled requests**, capture the task ID and follow-up request ID, body, and exact Due UTC, then lock. Tap the first alert, check **Review chapter 4 notes**, and inspect again. Require exactly one Chemistry follow-up reading **Next: Do five practice problems** with the original IDs and Due UTC. Relock before due, count actual presentations through due plus 15 seconds, and tap the updated alert. Record the arrival time, same-task destination and persisted checkmark. Mark this run's task done afterward.
3. **Early completion run.** Keep an unrelated task scheduled comfortably later. Repeat steps 1 and 2 with a fresh Chemistry task through the updated queue snapshot. Tap **Mark done** before due. Confirm **Completed** on Today, zero requests for this task, and the unrelated request's original ID, body and time. Lock through the original follow-up time plus 15 seconds and record whether the phone stayed quiet. If timing or alert identity is unclear in either run, repeat with fresh tasks. Ordinary timing allows 30 minutes after the first alert.
4. **Archive and delete a disposable task.** Complete a separate test task. Scroll vertically across the row, tap to open it and return, then swipe left and release. Even a full swipe should reveal **Archive** and keep the record on Today until tapped. Check the visible alternative and VoiceOver action. Tap Archive and open **More options → Archived Tasks**. Reopen the app and verify the archived task and its completion information. Tap **Delete permanently**, cancel once and check it remains, then repeat and confirm for this task only. Verify the unrelated task remains. With iOS **Settings → Accessibility → Motion → Reduce Motion** enabled, repeat the suggestion and swipe interactions to check the reduced transitions.

Record the physical results for this version separately from the earlier checkpoint results below. The following historical procedures refer to the Add Task controls available at those checkpoints.

**Milestone 1 passed on Claudio’s report.** Both diagnostic alerts reached his locked iPhone 14 Pro. After the first alert in the cancellation run, he canceled the follow-up and it did not appear. The reported device setup was iOS 27.0 and Expo Go 58.0.5. Actual arrival times, Focus state and other settings were unspecified.

**Original task workflow:** Claudio subsequently reported passing both headline delivery/routing and early-completion runs twice on the locked iPhone. Other checks below retain their individual evidence requirements. The earlier notification harness is under **More options → Notification diagnostics**. Its **Reset test** clears only its own pending requests.

## Revised Milestone 1 · Chemistry checklist

Claudio reported both Chemistry runs below passed on the locked iPhone 14 Pro at the Chemistry checkpoint. Exact timestamps and request IDs were not recorded here. Use fresh template tasks to repeat these runs.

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

## Editable Math checklist

**Claudio’s iPhone 14 Pro results for Math commit `63fc444`**

- **Run A passed.** Checking off **Review class notes** changed the follow-up to **Next: Solve five practice problems** with the same request ID and scheduled time. It appeared once and opened the same Math task with progress intact. Chemistry’s reminders were unaffected.
- **Run B passed.** **Mark done** cleared the Math requests before the deadline. The phone showed no Math follow-up during the observation window. The Chemistry reminder stayed queued.
- **Run C is partially verified.** Claudio saw the edited follow-up in the queue with the same request ID. Exact Due UTC equality, lock-screen delivery of the edited wording, and tap routing still need confirmation.

Use a fresh Chemistry task and Math task for each run. Complete each pair individually after recording its result. If you give a Math task a run-specific title, do so before recording its original schedule.

1. Connect the iPhone 14 Pro and laptop to the same Wi-Fi. Start Metro as described above, scan its QR code, and enable notifications in Insisto. Record iOS, Expo Go, Focus, Scheduled Summary, Lock Screen alerts, and preview visibility.
2. In **Today → Add task → Use Chemistry checklist**, turn **Follow up if still open** on and **Short test timing** off. Use **Time → Done choosing** to set the first alert at least 15 minutes ahead (45 minutes ahead for the normal-timing fallback). Save. Make sure both Chemistry alerts fall after the entire Math observation window.
3. For each snapshot, open **Today → More options → Scheduled requests**. Record task ID, request ID, kind, body, and full **Due UTC** for both Chemistry rows and all pending Math rows. The inspector's **Refresh requests** reads the native queue. Record any discrepancy before using the separate retry action.

**Run A — checkoff and delivery**

1. Open **Add task → Use Math checklist**, leave Follow up on, enable **Short test timing**, and tap **Save reminder**. The first alert is about 30 seconds after Save; the follow-up is 60 seconds after the first. Capture the original pair, including **Next: Review class notes**, then lock before the first alert.
2. Tap that first Math alert from the lock screen and check **Review class notes**. Tap **Back to Today** and inspect the queue. Exactly one Math follow-up must read **Next: Solve five practice problems**, with the original request ID, task ID, and identical Due UTC. Verify both Chemistry rows match the baseline.
3. Relock before the follow-up, preferably with 10 seconds to spare. Stay locked through **Due UTC + 15 seconds**, count the presentations, then tap the follow-up. Expect one updated alert opening the correct Math task with only step 1 checked.

**Run B — early Done**

1. With fresh tasks, repeat Run A through the post-checkoff snapshot. Return to **Today → the open Math task → Mark done** before its follow-up deadline. Confirm **Completed** on Today.
2. Inspect once more before the deadline: zero Math requests, both original Chemistry IDs, bodies, and deadlines intact. Relock and observe through **Math Due UTC + 15 seconds**. Expect no Math follow-up. If inspection and cancellation take too long, repeat with ordinary timing.

**Run C — delivery of an edited label**

1. With fresh later Chemistry reminders in place, create Math with **Follow up** off, **Short test timing** off, and its first reminder about five minutes ahead. Save, reopen Math, and tap **Edit task**. Turn Follow up and Short test timing on. Tap **Choose a date and time** and confirm the original future first time and a follow-up one minute later. Tap **Save changes**. Take the baseline now, after this deliberate timing change. Verify the actual pair in the queue, including **Next: Review class notes**.
2. Well before the first alert, check **Review class notes** in Math Detail. Capture a second snapshot showing **Next: Solve five practice problems**. Return to Math, tap **Edit task**, change only **Math step 2** to **Solve two slope problems**, and tap **Save changes** without restarting the timer.
3. Capture the third snapshot. Require exactly one Math **follow-up** reading **Next: Solve two slope problems**. Compare its task ID, request ID, and exact Due UTC across all three snapshots. The Math initial is still pending at its original time. Both Chemistry records match the baseline. Allow about two minutes for these checks.
4. Lock before the Math initial and leave that first notification alone. Count the edited follow-up through **Due UTC + 15 seconds**, then tap it. Expect one presentation with the edited wording, opening the same task with step 1 checked and the saved step 2 label unchecked.

**Timing fallback and evidence.** If the custom-time pair on the phone differs from its preview or the short interval is too tight, mark that attempt unverified. Use fresh tasks, leave **Short test timing** off, choose a Math first reminder several minutes ahead, and allow the full regular 30-minute follow-up interval. Place the Chemistry initial later than Math's deadline plus 15 seconds. For A and C, report the exact queue deadline separately from the actual lock-screen presentation time, count, observed delay, and tap destination. Use a second clock with seconds if available. For B, report the queue result and the end time of the quiet window. Repeat ambiguity with fresh tasks; leave elapsed or delivered requests alone. Record a confirmed duplicate, wrong body, changed deadline, wrong destination, or changed Chemistry request as a failure.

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
