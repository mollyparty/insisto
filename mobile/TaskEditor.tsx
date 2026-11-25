import DateTimePicker from '@react-native-community/datetimepicker';
import { useRef, useState, type ComponentRef } from 'react';
import { AccessibilityInfo, Alert, Keyboard, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import {
  DEFAULT_FOLLOWUP_MS, TEST_FOLLOWUP_MS, TEST_INITIAL_MS, createMathEditPatch, followupAt,
  freshChemistryChecklist, freshMathChecklist, validateDraft, type MathEditPatch, type Task, type TaskDraft,
} from './taskEngine';
import { Button, colors } from './ui';

type Props = {
  task?: Task;
  onSave: (draft: TaskDraft) => Promise<void>;
  onSaveMathEdit: (patch: MathEditPatch) => Promise<void>;
  onCancel: () => void;
  busy: boolean;
};

type Picker = 'date' | 'time';
type FormError = { field: 'title' | 'time' | 'save'; message: string } | { field: 'step'; id: string; message: string };

function newDraft(): TaskDraft {
  const initial = new Date(Date.now() + 60 * 60 * 1000);
  initial.setSeconds(0, 0);
  return { title: '', reminderAt: initial.getTime(), important: false, followUp: true, firstStep: '', shortTest: false };
}

function dateLabel(timestamp: number) {
  return new Date(timestamp).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
}

function timeLabel(timestamp: number, seconds: boolean) {
  return new Date(timestamp).toLocaleTimeString(undefined, {
    hour: 'numeric', minute: '2-digit', ...(seconds ? { second: '2-digit' } as const : {}),
  });
}

function Setting({ label, description, value, onChange, disabled }: {
  label: string; description: string; value: boolean; onChange: (next: boolean) => void; disabled: boolean;
}) {
  return (
    <View style={styles.setting}>
      <View style={styles.settingText}>
        <Text style={styles.label}>{label}</Text>
        <Text style={styles.hint}>{description}</Text>
      </View>
      <View style={styles.switchTarget}>
        <Switch accessibilityLabel={label} accessibilityHint={description} disabled={disabled}
          hitSlop={{ top: 7, bottom: 7, left: 4, right: 4 }} value={value} onValueChange={onChange}
          trackColor={{ true: colors.accent }} />
      </View>
    </View>
  );
}

export function TaskEditor({ task, onSave, onSaveMathEdit, onCancel, busy }: Props) {
  // App keys the editor by task ID. Refreshes must not move the starting point of an edit.
  const [opening] = useState<TaskDraft | undefined>(() => task && {
    title: task.title, reminderAt: task.reminderAt, important: task.important, followUp: task.followUp,
    firstStep: task.firstStep, shortTest: task.shortTest, checklistTemplate: task.checklistTemplate,
    checklist: task.checklist?.map(step => ({ ...step })),
  });
  const [draft, setDraft] = useState<TaskDraft>(() => opening ?? newDraft());
  const [startsOnSave, setStartsOnSave] = useState(false);
  const [picker, setPicker] = useState<Picker | null>(null);
  const [error, setError] = useState<FormError | null>(null);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const titleInput = useRef<ComponentRef<typeof TextInput>>(null);
  const stepInputs = useRef(new Map<string, ComponentRef<typeof TextInput>>());
  const stepOffsets = useRef(new Map<string, number>());
  const timeFieldY = useRef(0);
  const locked = busy || saving;
  const relative = draft.shortTest && startsOnSave;
  const delaySec = TEST_INITIAL_MS / 1000;
  const offset = draft.shortTest ? TEST_FOLLOWUP_MS : DEFAULT_FOLLOWUP_MS;
  const offsetLabel = offset % 60000 === 0 ? `${offset / 60000} min` : `${offset / 1000}s`;

  function change<K extends keyof TaskDraft>(key: K, value: TaskDraft[K]) {
    setError(null);
    setDraft(previous => ({ ...previous, [key]: value }));
  }

  function chooseTemplate(subject: 'Chemistry' | 'Math') {
    if (opening || draft.checklist?.length || locked) return;
    const title = `Study for ${subject.toLowerCase()}`;
    const apply = () => {
      setError(null);
      setDraft(previous => ({
        ...previous, title, firstStep: '',
        checklist: subject === 'Math' ? freshMathChecklist() : freshChemistryChecklist(),
        checklistTemplate: subject === 'Math' ? 'math' : undefined,
      }));
      Keyboard.dismiss();
    };
    if ((draft.title.trim() && draft.title.trim() !== title) || draft.firstStep.trim()) {
      Alert.alert(
        `Use ${subject} checklist?`,
        `Replace the task name and first step with the ${subject.toLowerCase()} template? Your reminder settings will be kept.`,
        [{ text: 'Keep my draft', style: 'cancel' }, { text: 'Use checklist', onPress: apply }],
      );
    } else {
      apply();
    }
  }

  function changeStep(id: string, text: string) {
    setError(null);
    setDraft(previous => ({
      ...previous,
      checklist: previous.checklist?.map(step => step.id === id ? { ...step, text } : step),
    }));
  }

  function openPicker(mode: Picker) {
    Keyboard.dismiss();
    setPicker(previous => previous === mode ? null : mode);
  }

  function selectDate(mode: Picker, value: Date) {
    if (!Number.isFinite(value.getTime())) return;
    const updated = new Date(draft.reminderAt);
    if (mode === 'date') {
      updated.setFullYear(value.getFullYear(), value.getMonth(), value.getDate());
    } else if (updated.getHours() !== value.getHours() || updated.getMinutes() !== value.getMinutes()) {
      updated.setHours(value.getHours(), value.getMinutes(), 0, 0);
    }
    change('reminderAt', updated.getTime());
  }

  async function save() {
    if (savingRef.current || busy) return;
    const now = Date.now();
    const result = {
      ...draft, title: draft.title.trim(), firstStep: draft.firstStep.trim(),
      reminderAt: relative ? Math.ceil((now + TEST_INITIAL_MS) / 1000) * 1000 : draft.reminderAt,
    };
    if (result.checklistTemplate === 'math' && result.title && result.checklist) {
      const blank = result.checklist.findIndex(step => !step.text.trim());
      if (blank !== -1) {
        const id = result.checklist[blank].id;
        const message = `Enter text for step ${blank + 1}.`;
        setError({ field: 'step', id, message });
        const y = stepOffsets.current.get(id);
        if (y !== undefined) scroll.current?.scrollTo({ y });
        stepInputs.current.get(id)?.focus();
        AccessibilityInfo.announceForAccessibility(message);
        return;
      }
    }
    const problem = validateDraft(result, opening?.checklistTemplate === 'math' ? opening : task, now);
    if (problem) {
      const field = result.title ? 'time' : 'title';
      setError({ field, message: problem });
      AccessibilityInfo.announceForAccessibility(problem);
      if (field === 'title') {
        scroll.current?.scrollTo({ y: 0 });
        titleInput.current?.focus();
      } else {
        Keyboard.dismiss();
        scroll.current?.scrollTo({ y: timeFieldY.current });
      }
      return;
    }
    savingRef.current = true;
    setSaving(true);
    setError(null);
    Keyboard.dismiss();
    try {
      if (opening?.checklistTemplate === 'math') {
        await onSaveMathEdit(createMathEditPatch(opening, result));
      } else {
        await onSave(result);
      }
    } catch (failure) {
      const message = failure instanceof Error ? failure.message : 'Couldn’t save the task. Please try again.';
      setError({ field: 'save', message });
      AccessibilityInfo.announceForAccessibility(message);
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  const next = followupAt(draft);
  return (
    <ScrollView ref={scroll} style={styles.page} contentContainerStyle={styles.content}
      automaticallyAdjustKeyboardInsets keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive">
      <View style={styles.header}>
        <View style={styles.cancel}><Button title="Cancel" variant="link" disabled={locked} onPress={onCancel} /></View>
        <Text accessibilityRole="header" style={styles.heading}>{opening ? 'Edit task' : 'Add task'}</Text>
      </View>
      {!opening && !draft.checklist?.length && (
        <View style={styles.field}>
          <Button title="Use Chemistry checklist" variant="secondary" disabled={locked} onPress={() => chooseTemplate('Chemistry')} />
          <Button title="Use Math checklist" variant="secondary" disabled={locked} onPress={() => chooseTemplate('Math')} />
        </View>
      )}
      <View style={styles.field}>
        <Text style={styles.label}>Task name</Text>
        <TextInput ref={titleInput} accessibilityLabel="Task name" autoCapitalize="sentences" editable={!locked}
          placeholder="Study for chemistry" placeholderTextColor={colors.muted} value={draft.title}
          onChangeText={text => change('title', text)} multiline submitBehavior="blurAndSubmit"
          style={styles.input} selectionColor={colors.accent} returnKeyType="done" />
        {error?.field === 'title' && <Text accessibilityRole="alert" style={styles.error}>{error.message}</Text>}
      </View>
      <View style={styles.field} onLayout={event => { timeFieldY.current = event.nativeEvent.layout.y; }}>
        <Text style={styles.label}>First reminder</Text>
        {relative ? (
          <Text style={styles.hint}>Due {delaySec} seconds after you save.</Text>
        ) : (
          <>
            <View style={styles.pickerRow}>
              {(['date', 'time'] as const).map(mode => {
                const label = mode === 'date' ? 'Date' : 'Time';
                const value = mode === 'date' ? dateLabel(draft.reminderAt) : timeLabel(draft.reminderAt, draft.shortTest);
                return <Pressable key={mode} accessibilityRole="button" accessibilityLabel={`${label}, ${value}`}
                  accessibilityState={{ expanded: picker === mode, disabled: locked }} disabled={locked}
                  onPress={() => openPicker(mode)} style={({ pressed }) => [styles.pickerButton, pressed && styles.pressed]}>
                  <Text style={styles.pickerLabel}>{label}</Text><Text style={styles.pickerValue}>{value}</Text>
                </Pressable>;
              })}
            </View>
            {picker && (
              <View style={styles.pickerPanel}>
                <DateTimePicker key={picker} mode={picker} value={new Date(draft.reminderAt)}
                  display={picker === 'date' ? 'inline' : 'spinner'} themeVariant="light"
                  accentColor={colors.accent} textColor={colors.ink} disabled={locked}
                  accessibilityLabel={picker === 'date' ? 'Reminder date' : 'Reminder time'}
                  onValueChange={(_, value) => selectDate(picker, value)} style={styles.picker} />
                <Button title="Done choosing" variant="link" disabled={locked} onPress={() => setPicker(null)} />
              </View>
            )}
          </>
        )}
        {error?.field === 'time' && <Text accessibilityRole="alert" style={styles.error}>{error.message}</Text>}
      </View>
      <View style={styles.settings}>
        <Setting label="Important" description="Give this task priority on Today." value={draft.important}
          onChange={value => change('important', value)} disabled={locked} />
        <View style={styles.rule} />
        <Setting label="Follow up if still open" description={`Send a second alert ${offsetLabel} after the first.`}
          value={draft.followUp} onChange={value => change('followUp', value)} disabled={locked} />
        {draft.followUp && (
          <Text style={styles.preview}>{relative
            ? `Follow-up · ${(TEST_INITIAL_MS + offset) / 1000} seconds after Save`
            : `Follow-up · ${dateLabel(next)} · ${timeLabel(next, draft.shortTest)}`}</Text>
        )}
      </View>
      {draft.checklistTemplate === 'math' ? (
        <>
          <Text accessibilityRole="header" style={styles.label}>Math checklist</Text>
          {draft.checklist?.map((step, index) => (
            <View key={step.id} style={styles.field}
              onLayout={event => { stepOffsets.current.set(step.id, event.nativeEvent.layout.y); }}>
              <Text style={styles.label}>Step {index + 1}{step.checked ? ' · Checked' : ''}</Text>
              <TextInput accessibilityLabel={`Math step ${index + 1}`}
                accessibilityHint={step.checked ? 'This step is checked.' : undefined}
                ref={input => {
                  if (input) stepInputs.current.set(step.id, input);
                  else stepInputs.current.delete(step.id);
                }}
                multiline submitBehavior="blurAndSubmit" returnKeyType="done" editable={!locked}
                style={styles.input} selectionColor={colors.accent} value={step.text}
                onChangeText={text => changeStep(step.id, text)} />
              {error?.field === 'step' && error.id === step.id &&
                <Text accessibilityRole="alert" style={styles.error}>{error.message}</Text>}
            </View>
          ))}
        </>
      ) : draft.checklist?.length ? (
        <View style={styles.field}>
          <Text accessibilityRole="header" style={styles.label}>Chemistry checklist</Text>
          {draft.checklist.map((step, index) => (
            <Text key={step.id} style={styles.step}>{index + 1}. {step.text}{step.checked ? ' · Checked' : ''}</Text>
          ))}
        </View>
      ) : (<View style={styles.field}>
        <Text style={styles.label}>First step <Text style={styles.hint}>· optional</Text></Text>
        <TextInput accessibilityLabel="First step, optional" editable={!locked} placeholder="Review chapter 4 notes"
          placeholderTextColor={colors.muted} selectionColor={colors.accent} value={draft.firstStep}
          onChangeText={text => change('firstStep', text)} style={styles.input} multiline
          submitBehavior="blurAndSubmit" returnKeyType="done" />
      </View>)}
      <View style={styles.testing}>
        <Setting label="Short test timing" description={`Test on your phone with a ${delaySec}s first reminder and a follow-up ${TEST_FOLLOWUP_MS / 1000}s later when enabled.`}
          value={draft.shortTest} disabled={locked} onChange={value => {
            setPicker(null);
            setStartsOnSave(value);
            change('shortTest', value);
          }} />
        {draft.shortTest && opening && (
          <Button title={relative ? 'Choose a date and time' : 'Restart test timing on Save'} variant="link" disabled={locked}
            onPress={() => { setStartsOnSave(!relative); setPicker(null); setError(null); }} />
        )}
      </View>
      {error?.field === 'save' && <Text accessibilityRole="alert" style={styles.error}>{error.message}</Text>}
      <Button title={saving ? 'Saving…' : opening ? 'Save changes' : 'Save reminder'} variant="primary" disabled={locked} onPress={() => void save()} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.paper },
  content: { paddingHorizontal: 22, paddingTop: 6, paddingBottom: 32, gap: 22 },
  header: { gap: 2 },
  cancel: { alignSelf: 'flex-start' },
  heading: { color: colors.ink, fontSize: 32, fontWeight: '700' },
  field: { gap: 8 },
  step: { fontSize: 16, color: colors.ink },
  label: { color: colors.ink, fontSize: 17, fontWeight: '600' },
  hint: { color: colors.muted, fontSize: 15, fontWeight: '400' },
  input: { minHeight: 50, paddingVertical: 12, paddingHorizontal: 14, fontSize: 17, color: colors.ink,
    borderColor: colors.line, borderWidth: 1, borderRadius: 10, backgroundColor: colors.surface },
  pickerRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  pickerButton: { flexGrow: 1, flexBasis: 135, minHeight: 52, borderColor: colors.line, borderWidth: 1,
    backgroundColor: colors.surface, borderRadius: 10, gap: 3, paddingHorizontal: 14, paddingVertical: 10 },
  pickerLabel: { fontSize: 14, color: colors.muted }, pickerValue: { fontSize: 17, color: colors.ink },
  pressed: { opacity: .7 },
  pickerPanel: { paddingVertical: 6, borderRadius: 12, backgroundColor: colors.surface },
  picker: { width: '100%' },
  settings: { gap: 12, borderColor: colors.line, borderWidth: 1, padding: 14, borderRadius: 12 },
  setting: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  settingText: { flex: 1, gap: 4 },
  switchTarget: { minWidth: 51, minHeight: 44, justifyContent: 'center', alignItems: 'center' },
  rule: { height: StyleSheet.hairlineWidth, backgroundColor: colors.line },
  preview: { color: colors.accent, fontSize: 15, fontWeight: '600' },
  testing: { gap: 8 },
  error: { color: colors.ink, fontSize: 16, fontWeight: '600' },
});
