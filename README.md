<p align="center">
  <img src="docs/images/insisto-logo.svg" alt="Insisto symbol and wordmark" width="280">
</p>

# Insisto

**Know when to start, not just when it’s due.**

Exam tomorrow. You swipe away your study reminder at dinner. Insisto checks back while there’s still time to study.

Insisto shows the featured task’s next unfinished step on **Today**. Check a step, and its pending follow-up can change its wording while keeping the time you chose. Tap **Continue** or a reminder to reopen that task with your progress saved on the phone.

## Start with a checklist

In **Today → Add task**, enter a title and focus **New step**. Tap any suggested step to add an editable row, or write your own steps. The five prepared scenarios work offline.

| Task title | Suggested steps in order |
| --- | --- |
| Study for chemistry | Review chapter 4 notes → Do five practice problems → Review your mistakes |
| Study for math | Review class notes → Solve five practice problems → Check and correct your answers |
| Shop for groceries | Review your grocery list → Head to the supermarket → Check your cart against the list before checkout |
| Go to the barbershop | Pack your shampoo if you’re bringing it → Head to the barbershop → Get your haircut |
| Pack for a trip | Check the weather and make a packing list → Pack clothes and toiletries → Check your ID, charger, and essentials |

Each checkbox responds to touch. Once a checkoff saves, Task Detail updates the next action, the count (for example, **1 of 3 steps done**), and the cobalt progress bar. Unchecking reverses the count. With Reduce Motion enabled the bar goes straight to its new value. Checking every step clears a pending follow-up and leaves the task open. **Mark done** completes it, clears its remaining reminders, and requests one iOS success haptic when available.

**Important** gives a task priority on Today. **Follow up if still open** controls the second alert independently. You can make a next step smaller, reuse a completed checklist as a fresh draft, or archive a completed task under **Actions → Archive**.

## Run on an iPhone from a fresh clone

Use a GitHub account with access to this repository, Node.js 24.x (24.3 or newer), npm, and an iPhone with Expo Go compatible with SDK 58. The filmed app uses TypeScript, Expo 58.0.26, and React Native 0.88.1. AsyncStorage keeps tasks on the phone, and `expo-notifications` schedules local alerts. The checks below ran with Node.js 24.18.1 and npm 11.16.0.

1. Connect the computer and iPhone to the same Wi-Fi. From PowerShell, clone the repository, install its locked dependencies, and sign in to Expo CLI.

   ```powershell
   git clone https://github.com/mollyparty/insisto.git
   cd insisto/mobile
   npm.cmd ci
   npx.cmd expo login
   ```

2. Sign in to Expo Go on the iPhone with the **same Expo account**. From the same terminal, run `npm.cmd start -- --port 8089`. Leave Metro running, scan its QR code with the iPhone Camera, and open Insisto in Expo Go. [Expo’s iPhone sign-in guide](https://docs.expo.dev/troubleshooting/expo-go-sign-in-required/)
3. Save a task, tap **Enable notifications**, and allow alerts in the iOS prompt. If permission was previously denied, use **Open iOS Settings** from Today and allow notifications for Expo Go. For the Home Screen demo, enable banners.

## Reproduce the two demo runs

For either run, enable **Follow up if still open** and **Short test timing** before tapping **Save**. The first alert is due about 30 seconds after saving and the follow-up 60 seconds after that. With ordinary timing, the follow-up is due 30 minutes after the first reminder.

- **Chemistry · updated follow-up.** Add the three Chemistry steps. In **Today → More options → Scheduled requests**, note the follow-up’s request ID, task ID, and Due UTC. After the first alert, check **Review chapter 4 notes**. The next step becomes **Do five practice problems**. In Scheduled requests, look for one Chemistry follow-up with the new wording and the same IDs and due time. Go to the iPhone Home Screen before it is due. Tap the banner to reopen Chemistry with the first step checked.
- **Math · Early Done.** Schedule an unrelated reminder several minutes ahead. Create a fresh Math checklist and note its follow-up’s Due UTC. Tap **Mark done** before that deadline. Check **Completed** on Today, then confirm that Math’s pending requests have cleared and the unrelated request still has its original ID and time. For a separate quiet-phone check, lock the iPhone through the original Math deadline plus 15 seconds.

## Verification

Both demos were recorded from app commit `7b98222792fad54e4f08e4323f010b67768d379f`. The notification banner in the footage appears on an **unlocked iPhone Home Screen**. Locked-phone delivery and the Early Done quiet window have separate device checks. [iPhone test guide](mobile/DEVICE-TEST.md)

On that app commit, TypeScript, all 102 automated tests, and the iOS export passed. Mounted checks with a mocked notification queue verified that a Chemistry checkoff preserves the follow-up’s identity and due time and that early completion clears only the selected task’s pending reminders. Haptic tests counted calls to the native API.

Run these checks from `mobile/`.

```powershell
npm.cmd run typecheck
npm.cmd test
npx.cmd expo export --platform ios
```
