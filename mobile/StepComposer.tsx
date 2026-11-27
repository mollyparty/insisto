import { useState, type ComponentRef, type RefObject } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import type { ChecklistStep } from './taskEngine';
import { suggestionsFor } from './checklistSuggestions';
import { colors } from './ui';

type Props = {
  title: string;
  steps: readonly ChecklistStep[];
  value: string;
  locked: boolean;
  inputRef: RefObject<ComponentRef<typeof TextInput> | null>;
  onChange: (text: string) => void;
  onAdd: () => void;
  onSuggest: (step: ChecklistStep) => void;
};

export function StepComposer({ title, steps, value, locked, inputRef, onChange, onAdd, onSuggest }: Props) {
  const [focused, setFocused] = useState(false);
  const options = focused ? suggestionsFor(title, value, steps) : [];
  const canAdd = !!value.trim() && !locked;
  const lastStep = focused && steps[steps.length - 1]?.text.trim();
  return (
    <View style={s.section}>
      <View style={s.labelRow}>
        <Text style={s.label}>Steps</Text>
        <Text style={s.hint} numberOfLines={1}>
          {steps.length ? `${steps.length} added` : 'Optional'}{lastStep ? ` · ${lastStep}` : ''}
        </Text>
      </View>
      <View style={s.entry}>
        <TextInput ref={inputRef} accessibilityLabel="New step" placeholder="Write a step" placeholderTextColor={colors.muted}
          editable={!locked} value={value} onChangeText={onChange} onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)} onSubmitEditing={canAdd ? onAdd : undefined}
          submitBehavior={canAdd ? 'submit' : 'blurAndSubmit'} returnKeyType="done" multiline style={[s.input, focused && s.focused]}
          selectionColor={colors.accent} />
        <Pressable accessibilityRole="button" accessibilityLabel="Add step" disabled={!canAdd}
          accessibilityState={{ disabled: !canAdd }} onPress={onAdd}
          style={({ pressed }) => [s.add, !canAdd && s.disabled, pressed && s.chipPressed]}>
          <Text style={s.addText}>Add</Text>
        </Pressable>
      </View>
      {options.length > 0 && (
        <View style={s.suggestions}>
          <Text accessibilityRole="header" style={s.caption}>Suggested steps</Text>
          <View style={s.chips}>
            {options.map(step => (
              <Pressable key={step.id} accessibilityRole="button" accessibilityLabel={`Add ${step.text}`}
                accessibilityState={{ disabled: locked }} disabled={locked}
                onPress={() => onSuggest(step)} style={({ pressed }) => [s.chip, pressed && s.chipPressed]}>
                <Text style={s.chipText}>+ {step.text}</Text>
              </Pressable>
            ))}
          </View>
        </View>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  section: { gap: 8 },
  labelRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', gap: 8 },
  label: { fontSize: 19, fontWeight: '700', color: colors.ink },
  hint: { flexShrink: 1, fontSize: 15, fontWeight: '400', color: colors.muted },
  entry: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  input: { flex: 1, minWidth: 0, minHeight: 50, paddingVertical: 12, paddingHorizontal: 14, fontSize: 17,
    color: colors.ink, borderColor: colors.controlLine, borderWidth: 1, borderRadius: 10, backgroundColor: colors.surface },
  focused: { borderColor: colors.accent },
  add: { minWidth: 48, minHeight: 48, paddingHorizontal: 10, justifyContent: 'center', alignItems: 'center', borderRadius: 10 },
  addText: { fontSize: 17, fontWeight: '600', color: colors.accent },
  disabled: { opacity: 0.45 },
  suggestions: { gap: 5, paddingTop: 3 },
  caption: { fontSize: 14, fontWeight: '600', color: colors.muted },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { maxWidth: '100%', minHeight: 44, justifyContent: 'center', paddingHorizontal: 10, paddingVertical: 6,
    borderColor: colors.controlLine, borderWidth: 1, borderRadius: 12, backgroundColor: colors.surface },
  chipText: { fontSize: 15, fontWeight: '500', color: colors.accent },
  chipPressed: { opacity: 0.65 },
});
