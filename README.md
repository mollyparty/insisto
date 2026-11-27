<p align="center">
  <img src="docs/images/insisto-logo.svg" alt="Insisto symbol and wordmark" width="280">
</p>

# Insisto

**Know when to start, not just when it’s due.**

Exam tomorrow. You swipe away your study reminder at dinner. Insisto checks back while there’s still time to study.

Insisto is a student reminder app that points you to the next unfinished step. You set the reminder time and decide whether you want a follow-up. As you work through the Chemistry checklist, the follow-up changes what it says and keeps the time you chose. Finishing the task early clears its pending reminders.

## What the MVP does

- Create and edit tasks from **Today**. Tasks, completion, and checklist progress persist on the phone across relaunch.
- Use **Important** to give a task visual priority. Use **Follow up if still open** independently to schedule a second alert. Ordinary tasks can include a first step you write yourself.
- Type your own steps or pick individual offline suggestions for Chemistry or Math. The checklist keeps your order, and you can edit its wording.
- Archive completed tasks from Today. **More options → Archived Tasks** holds those records until you confirm permanent deletion of an individual task.
- Check off chapter 4 while the follow-up is pending. Its text changes to **“Next: Do five practice problems”** at the original scheduled time. Tapping it opens the same task.
- Checking every step clears the pending follow-up. **Mark done** completes the task and cancels its remaining alerts. Other tasks keep their schedules.

## Run on an iPhone

The app uses Expo SDK 58, React Native, TypeScript, `expo-notifications` for local alerts, and AsyncStorage for task progress. Use Node.js 24.3 or newer in the 24.x line, npm, and an iPhone with an SDK 58-compatible version of Expo Go. Connect the laptop and iPhone to the same Wi-Fi.

From the repository root, run:

```sh
cd mobile
npm ci
npm start
```

Scan the Metro QR code with the iPhone Camera and open the project in Expo Go. When Insisto offers notification setup, tap **Enable notifications** and allow alerts. You can also enable them later from Today. In Windows PowerShell, use `npm.cmd` if needed.

## Try the Chemistry demo

1. Open **Today → Add task**, enter **Study for chemistry**, and focus **New step**. Tap **Review chapter 4 notes**, **Do five practice problems**, and **Review your mistakes** individually. Turn on **Important** to feature the card, **Follow up if still open** for the second alert, and **Short test timing**. Tap **Save reminder**. The first alert is due about 30 seconds after saving and the follow-up 60 seconds later. The regular follow-up interval is 30 minutes.
2. Lock the phone. Tap the first alert, check **Review chapter 4 notes**, and relock before the follow-up is due. When **“Next: Do five practice problems”** appears, tap it to reopen the Chemistry task with chapter 4 checked.
3. Schedule an unrelated task several minutes ahead, then repeat with a fresh Chemistry task. After checking chapter 4, tap **Mark done** before the follow-up is due. Confirm Chemistry is completed on Today and the unrelated alert is still queued. Relock and wait at least 15 seconds past the Chemistry deadline.

**More options → Scheduled requests** shows the pending notification text, request ID, task ID, and due time. See the [iPhone device test guide](mobile/DEVICE-TEST.md) for the before-and-after queue checks and locked-screen procedure.

## Development checks

From `mobile/`, run:

```sh
npm run typecheck
npm test
```

At the Chemistry checkpoint, TypeScript, all 51 automated tests, the iOS bundle export, and the rendered app checks passed. Claudio subsequently reported that both locked-iPhone runs passed: the updated follow-up arrived at its original time and opened the same task, and early completion canceled Chemistry’s follow-up while the unrelated alert remained scheduled.

## Roadmap

Claudio reported that Math delivery and early completion passed at the Math checkpoint. The [device guide](mobile/DEVICE-TEST.md#editable-math-checklist) records the remaining edited-wording check. Barbershop, a broader visual review against Demo V2, AI-assisted suggestions, deadline-based start-time planning, and classroom integrations are future work.
