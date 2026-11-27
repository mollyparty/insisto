import { Pressable, StyleSheet, Text } from 'react-native';

export const colors = {
  ink: '#141414',
  paper: '#EEF0F2',
  accent: '#06469F',
  success: '#426A52',
  muted: '#49515A',
  line: '#B5BBC2',
  controlLine: '#77818A',
  surface: '#FFFFFF',
} as const;

const shortDate = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' });
const time = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });
const timeWithSeconds = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit', second: '2-digit' });

export function formatAlertTime(timestamp: number, now: number, seconds = false) {
  const date = new Date(timestamp);
  const clock = (seconds ? timeWithSeconds : time).format(date);
  if (date.toDateString() === new Date(now).toDateString()) return clock;
  return `${shortDate.format(date)} · ${clock}`;
}

type ButtonProps = {
  title: string;
  onPress: () => void;
  disabled?: boolean;
  variant?: 'primary' | 'secondary' | 'link';
  accessibilityLabel?: string;
};

export function Button({ title, onPress, disabled = false, variant = 'primary', accessibilityLabel }: ButtonProps) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? title}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        buttons.base, buttons[variant], disabled && buttons.disabled, pressed && buttons.pressed,
      ]}>
      <Text style={[buttons.label, variant === 'primary' ? buttons.light : buttons.dark]}>
        {title}
      </Text>
    </Pressable>
  );
}

export const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.paper },
  content: { flexGrow: 1, paddingHorizontal: 22, paddingTop: 8, paddingBottom: 22, gap: 20 },
  heading: { color: colors.ink, fontSize: 25, fontWeight: '700' },
  title: { color: colors.ink, fontSize: 39, fontWeight: '700', letterSpacing: -1 },
  body: { color: colors.ink, fontSize: 17 },
  muted: { color: colors.muted, fontSize: 15 },
});

const buttons = StyleSheet.create({
  base: {
    alignItems: 'center', justifyContent: 'center', minWidth: 44, minHeight: 48,
    borderRadius: 12, paddingVertical: 10, paddingHorizontal: 16,
  },
  primary: { backgroundColor: colors.accent },
  secondary: { borderWidth: 1, borderColor: colors.line, backgroundColor: colors.surface },
  link: { alignSelf: 'flex-start', paddingHorizontal: 0 },
  label: { fontSize: 17, textAlign: 'center', fontWeight: '600' },
  light: { color: colors.paper },
  dark: { color: colors.accent },
  disabled: { opacity: 0.55 },
  pressed: { opacity: 0.7 },
});
