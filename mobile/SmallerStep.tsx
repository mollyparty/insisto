import { useEffect, useRef, useState, type ComponentRef, type RefObject } from 'react';
import { AccessibilityInfo, LayoutAnimation, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import type { ChecklistStep } from './taskEngine';
import { Button, colors, styles } from './ui';

const suggestions: Readonly<Record<string, readonly string[]>> = {
  'review chapter 4 notes': [
    'Read the first page of your chapter 4 notes',
    'Highlight three key terms in your chapter 4 notes',
  ],
  'do five practice problems': ['Do one practice problem', 'Read the first problem and list what you know'],
  'review your mistakes': ['Find one problem you missed', 'Write one sentence about your first mistake'],
  'review class notes': ['Read the first example in your class notes', 'Circle one formula to practice'],
  'solve five practice problems': ['Solve one practice problem', 'Write the first equation for problem one'],
  'check and correct your answers': ['Check your answer to the first problem', 'Redo one calculation'],
};

function choicesFor(label: string) {
  const key = label.trim().toLowerCase();
  return Object.hasOwn(suggestions, key) ? suggestions[key] : [];
}

type Preview = { id: string; before: string; text?: string; choice?: string };
type Receipt = { id: string; before: string; after: string; restored?: boolean };

type Props = {
  current?: ChecklistStep;
  busy: boolean;
  reducedMotion: boolean;
  heading: RefObject<ComponentRef<typeof Text> | null>;
  onRenameStep: (stepId: string, expectedLabel: string, nextLabel: string) => Promise<void>;
};

export function SmallerStep({ current, busy, reducedMotion, heading, onRenameStep }: Props) {
  // Freeze the exact step being previewed. A lifecycle refresh may change the live next step.
  const [draft, setDraft] = useState<Preview>();
  const [receipt, setReceipt] = useState<Receipt>();
  const [message, setMessage] = useState('');
  const [focused, setFocused] = useState(false);
  const [writing, setWriting] = useState<'save' | 'undo'>();
  const locked = useRef(false);
  const mounted = useRef(true);
  const entry = useRef<ComponentRef<typeof Pressable>>(null);
  const panelHeading = useRef<ComponentRef<typeof Text>>(null);
  const field = useRef<ComponentRef<typeof TextInput>>(null);
  const confirmation = useRef<ComponentRef<typeof Text>>(null);
  const focus = useRef<'entry' | 'panel' | 'field' | 'typing' | 'confirmation' | undefined>(undefined);
  const choices = draft ? choicesFor(draft.before) : [];
  const choosing = draft !== undefined && draft.text === undefined;
  const moved = draft && (!current || current.id !== draft.id || current.text !== draft.before);
  const ownReceipt = receipt && receipt.id === current?.id ? receipt : undefined;
  const disabled = busy || !!writing;

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  useEffect(() => {
    const target = focus.current;
    if (!target) return;
    const frame = requestAnimationFrame(() => {
      if (focus.current !== target) return;
      focus.current = undefined;
      if (target === 'typing') { field.current?.focus(); return; }
      const node = target === 'panel' ? panelHeading.current : target === 'field' ? field.current :
        target === 'confirmation' ? confirmation.current : entry.current ?? heading.current;
      if (node) AccessibilityInfo.sendAccessibilityEvent(node, 'focus');
    });
    return () => cancelAnimationFrame(frame);
  }, [!!draft, choosing, receipt, heading]);

  useEffect(() => {
    if (!receipt || current?.id === receipt.id) return;
    setReceipt(undefined);
    if (!draft) setMessage('');
  }, [receipt, current?.id, draft]);

  function transition() {
    if (!reducedMotion) LayoutAnimation.configureNext({
      duration: 170,
      create: { type: 'easeInEaseOut', property: 'opacity' },
      update: { type: 'easeInEaseOut' },
      delete: { type: 'easeInEaseOut', property: 'opacity' },
    });
  }

  function open() {
    if (!current || disabled || locked.current) return;
    const prepared = choicesFor(current.text).length > 0;
    transition();
    focus.current = prepared ? 'panel' : 'typing';
    setDraft({ id: current.id, before: current.text, text: prepared ? undefined : '' });
    setFocused(false);
    setMessage('');
  }

  function close() {
    if (locked.current) return;
    field.current?.blur();
    transition();
    focus.current = 'entry';
    setDraft(undefined);
    setMessage('');
  }

  function pick(value?: string) {
    if (!draft || disabled || locked.current) return;
    transition();
    focus.current = value ? 'field' : 'typing';
    setDraft({ ...draft, text: value ?? '', choice: value });
    setMessage('');
  }

  async function apply(undo: boolean) {
    if (disabled || locked.current) return;
    const change = undo ? ownReceipt && { id: ownReceipt.id, before: ownReceipt.after, after: ownReceipt.before } :
      draft && { id: draft.id, before: draft.before, after: draft.text?.trim() ?? '' };
    if (!change) return;
    if (!change.after || change.after === change.before) {
      setMessage(change.after ? 'Give the step new wording before saving.' : 'Enter a smaller step before saving.');
      field.current?.focus();
      return;
    }
    locked.current = true;
    setWriting(undo ? 'undo' : 'save');
    setMessage('');
    try {
      await onRenameStep(change.id, change.before, change.after);
      if (!mounted.current) return;
      field.current?.blur();
      transition();
      focus.current = 'confirmation';
      setReceipt({ ...change, restored: undo });
      setDraft(undefined);
    } catch (error) {
      if (mounted.current) setMessage(error instanceof Error ? error.message :
        'Couldn’t save the change. Try again.');
    } finally {
      locked.current = false;
      if (mounted.current) setWriting(undefined);
    }
  }

  if (!draft && !current) return null;
  if (!draft) return <View style={s.actions}>
    <Pressable ref={entry} accessibilityRole="button" accessibilityState={{ expanded: false, disabled }}
      disabled={disabled} onPress={open} style={({ pressed }) => [s.entry, pressed && s.pressed]}>
      <Text style={s.entryText}>Make this step smaller</Text>
      <View accessible={false} style={s.chevron} />
    </Pressable>
    {ownReceipt && <View style={s.receipt}>
      <Text ref={confirmation} accessible style={s.receiptText}>{ownReceipt.restored ? 'Original step restored.' : 'Step saved.'}</Text>
      {!ownReceipt.restored && <Pressable accessibilityRole="button" accessibilityLabel="Undo" disabled={disabled}
        accessibilityState={{ disabled }} onPress={() => { void apply(true); }}
        style={({ pressed }) => [s.undo, pressed && s.pressed]}>
        <Text style={s.entryText}>{writing === 'undo' ? 'Restoring…' : 'Undo'}</Text>
      </Pressable>}
    </View>}
    {!!message && <Text accessibilityRole="alert" style={s.receiptText}>{message}</Text>}
  </View>;

  return <View style={s.panel}>
    {choosing ? <>
      <Text ref={panelHeading} accessible accessibilityRole="header" style={s.title}>Try a smaller step</Text>
      {choices.map(label => <Pressable key={label} accessibilityRole="button" accessibilityLabel={label}
        disabled={disabled || !!moved} accessibilityState={{ disabled: disabled || !!moved }} onPress={() => pick(label)}
        style={({ pressed }) => [s.choice, pressed && s.pressedChoice]}>
        <Text style={s.choiceText}>{label}</Text>
      </Pressable>)}
      <View style={s.buttons}>
        <Button title="Write my own step" variant="link" onPress={() => pick()} disabled={disabled || !!moved} />
        <Button title="Cancel" variant="link" onPress={close} disabled={!!writing} />
      </View>
    </> : <>
      <View style={s.fieldGroup}>
        <Text style={s.label}>Current step</Text>
        <Text selectable style={styles.body}>{draft.before}</Text>
      </View>
      <View style={s.fieldGroup}>
        <View style={s.labelRow}>
          <Text style={s.label}>Smaller step</Text>
          {draft.choice && draft.choice === draft.text && <Text style={s.selected}>✓ Selected suggestion</Text>}
        </View>
        <TextInput ref={field} accessibilityLabel="Smaller step" value={draft.text} editable={!disabled}
          placeholder="What’s one thing you can do first?" placeholderTextColor={colors.muted}
          multiline scrollEnabled={false} selectionColor={colors.accent} style={[s.input, focused && s.inputFocused]}
          onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
          onChangeText={text => { setDraft(previous => previous && { ...previous, text }); setMessage(''); }} />
      </View>
      <View style={s.buttons}>
        <Button title={writing === 'save' ? 'Saving…' : 'Save step'} disabled={disabled || !!moved}
          onPress={() => { void apply(false); }} />
        <Button title="Cancel" variant="link" disabled={!!writing} onPress={close} />
      </View>
    </>}
    {moved && <Text accessibilityRole="alert" style={styles.body}>{choosing
      ? 'Your next step changed. Cancel to return to your checklist.'
      : current ? 'Your next step changed. You can copy your draft, then cancel to review the current step.'
        : 'This step is no longer open. You can copy your draft before closing.'}</Text>}
    {!!message && !moved && <Text accessibilityRole="alert" style={styles.body}>{message}</Text>}
  </View>;
}

const s = StyleSheet.create({
  actions: { gap: 4 },
  entry: { minHeight: 44, maxWidth: '100%', alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center',
    gap: 10, paddingVertical: 8, paddingHorizontal: 13, borderRadius: 12, borderWidth: 1, borderColor: colors.paper },
  entryText: { fontSize: 16, fontWeight: '600', color: colors.surface, flexShrink: 1 },
  chevron: { width: 7, height: 7, borderRightWidth: 2, borderBottomWidth: 2,
    borderColor: colors.surface, transform: [{ rotate: '45deg' }], marginRight: 2 },
  pressed: { opacity: 0.7 },
  receipt: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', columnGap: 14 },
  receiptText: { fontSize: 15, color: colors.paper, flexShrink: 1 },
  undo: { minHeight: 44, minWidth: 44, paddingVertical: 8, justifyContent: 'center' },
  panel: { backgroundColor: colors.surface, borderRadius: 14, padding: 16, gap: 12 },
  title: { color: colors.ink, fontSize: 19, fontWeight: '700' },
  choice: { minHeight: 44, justifyContent: 'center', backgroundColor: colors.paper, paddingHorizontal: 12,
    paddingVertical: 10, borderRadius: 10 },
  choiceText: { color: colors.accent, fontWeight: '600', fontSize: 16 },
  pressedChoice: { opacity: 0.7 },
  fieldGroup: { gap: 4 },
  labelRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: 8 },
  label: { color: colors.muted, fontSize: 14, fontWeight: '600' },
  selected: { color: colors.accent, fontSize: 14, fontWeight: '600' },
  input: { minHeight: 52, fontSize: 17, color: colors.ink, borderColor: colors.controlLine, borderWidth: 1,
    borderRadius: 9, backgroundColor: colors.surface, paddingHorizontal: 12, paddingVertical: 10 },
  inputFocused: { borderColor: colors.accent },
  buttons: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', columnGap: 20, rowGap: 4 },
});
