import { useEffect, useState } from 'react';
import { Animated, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { freshChemistryChecklist, freshMathChecklist, type ChecklistStep } from './taskEngine';
import { colors } from './ui';
import { useReducedMotion } from './useReducedMotion';

const prepared = [
  { subject: /\b(?:chemistry|chem)\b/i, steps: freshChemistryChecklist().map(step => ({ ...step, id: 'chemistry-' + step.id })) },
  { subject: /\b(?:mathematics|maths?)\b/i, steps: freshMathChecklist().map(step => ({ ...step, id: 'math-' + step.id })) },
];

function suggestionsFor(title: string, query: string, added: readonly ChecklistStep[]) {
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const context = prepared.filter(group => group.subject.test(title) || group.subject.test(query));
  if (!context.length && !terms.length) return [];
  return (context.length ? context : prepared).flatMap(({ subject, steps }) => {
    const words = terms.filter(term => !subject.test(term));
    return steps.filter(step =>
      words.every(word => step.text.toLowerCase().includes(word)) &&
      !added.some(row => row.id === step.id || row.text.trim().toLowerCase() === step.text.toLowerCase()));
  });
}

type Props = {
  title: string;
  steps: readonly ChecklistStep[];
  value: string;
  locked: boolean;
  onChange: (text: string) => void;
  onAdd: () => void;
  onSuggest: (step: ChecklistStep) => void;
};

function SuggestionChips({ steps, onSelect, disabled, reduced }: {
  steps: ChecklistStep[]; onSelect: (step: ChecklistStep) => void; disabled: boolean; reduced: boolean;
}) {
  const [opacity] = useState(() => new Animated.Value(reduced ? 1 : 0.75));
  useEffect(() => {
    if (reduced) {
      opacity.setValue(1);
      return;
    }
    const animation = Animated.timing(opacity, { toValue: 1, duration: 130, useNativeDriver: true });
    animation.start();
    return () => animation.stop();
  }, [opacity, reduced]);

  return (
    <Animated.View style={[s.suggestions, { opacity }]}>
      <Text accessibilityRole="header" style={s.caption}>Suggested steps</Text>
      <ScrollView horizontal keyboardShouldPersistTaps="handled" showsHorizontalScrollIndicator={false}
        contentContainerStyle={s.chips}>
        {steps.map(step => (
          <Pressable key={step.id} accessibilityRole="button" accessibilityLabel={`Add ${step.text}`}
            accessibilityState={{ disabled }} disabled={disabled} onPress={() => onSelect(step)}
            style={({ pressed }) => [s.chip, pressed && s.chipPressed]}>
            <Text style={s.chipText}>{step.text}</Text>
          </Pressable>
        ))}
      </ScrollView>
    </Animated.View>
  );
}

export function StepComposer({ title, steps, value, locked, onChange, onAdd, onSuggest }: Props) {
  const [focused, setFocused] = useState(false);
  const reduced = useReducedMotion();
  const options = focused ? suggestionsFor(title, value, steps) : [];
  const canAdd = !!value.trim() && !locked;
  return (
    <View style={s.section}>
      <Text style={s.label}>Steps <Text style={s.hint}>· optional</Text></Text>
      <View style={s.entry}>
        <TextInput accessibilityLabel="New step" placeholder="Write a step" placeholderTextColor={colors.muted}
          editable={!locked} value={value} onChangeText={onChange} onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)} onSubmitEditing={canAdd ? onAdd : undefined}
          submitBehavior="submit" returnKeyType="next" multiline style={[s.input, focused && s.focused]}
          selectionColor={colors.accent} />
        <Pressable accessibilityRole="button" accessibilityLabel="Add step" disabled={!canAdd}
          accessibilityState={{ disabled: !canAdd }} onPress={onAdd}
          style={({ pressed }) => [s.add, !canAdd && s.disabled, pressed && s.chipPressed]}>
          <Text style={s.addText}>Add</Text>
        </Pressable>
      </View>
      {options.length > 0 && <SuggestionChips steps={options} onSelect={onSuggest} disabled={locked} reduced={reduced} />}
    </View>
  );
}

const s = StyleSheet.create({
  section: { gap: 8 },
  label: { fontSize: 17, fontWeight: '600', color: colors.ink },
  hint: { fontSize: 15, fontWeight: '400', color: colors.muted },
  entry: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  input: { flex: 1, minWidth: 0, minHeight: 50, paddingVertical: 12, paddingHorizontal: 14, fontSize: 17,
    color: colors.ink, borderColor: colors.line, borderWidth: 1, borderRadius: 10, backgroundColor: colors.surface },
  focused: { borderColor: colors.accent },
  add: { minWidth: 48, minHeight: 48, paddingHorizontal: 10, justifyContent: 'center', alignItems: 'center', borderRadius: 10 },
  addText: { fontSize: 17, fontWeight: '600', color: colors.accent },
  disabled: { opacity: 0.45 },
  suggestions: { gap: 4 },
  caption: { fontSize: 14, fontWeight: '600', color: colors.muted },
  chips: { gap: 8, alignItems: 'flex-start' },
  chip: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 12, paddingVertical: 8,
    borderColor: colors.line, borderWidth: 1, borderRadius: 12, backgroundColor: colors.surface },
  chipText: { fontSize: 15, fontWeight: '500', color: colors.accent },
  chipPressed: { opacity: 0.65 },
});
