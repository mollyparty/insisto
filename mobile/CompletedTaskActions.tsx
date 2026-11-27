import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Animated, PanResponder, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { colors } from './ui';

type Props = {
  children: ReactNode;
  id: string;
  title: string;
  featured: boolean;
  busy: boolean;
  open: boolean;
  reducedMotion: boolean;
  onReveal: (id: string | null) => void;
  onArchive: (id: string) => void;
};

export function CompletedTaskActions({ children, id, title, featured, busy, open, reducedMotion, onReveal, onArchive }: Props) {
  const { fontScale, width } = useWindowDimensions();
  const actionWidth = Math.min(Math.max(96, 84 * fontScale), (width - 44) * 0.5);
  const stackActions = (width - 44 - actionWidth) / fontScale < 160;
  const [offset] = useState(() => new Animated.Value(0));
  // Keep the title and completion cue in view as the trailing action is uncovered.
  const contentInset = useMemo(() => offset.interpolate({
    inputRange: [-actionWidth, 0], outputRange: [actionWidth, 0], extrapolate: 'clamp',
  }), [offset, actionWidth]);
  const start = useRef(0);
  const settle = useCallback((revealed: boolean) => {
    const target = revealed ? -actionWidth : 0;
    offset.stopAnimation(value => {
      if (value === target) return;
      if (reducedMotion) offset.setValue(target);
      else Animated.timing(offset, { toValue: target, duration: 150, useNativeDriver: false }).start();
    });
  }, [actionWidth, offset, reducedMotion]);

  useEffect(() => {
    settle(open);
    return () => offset.stopAnimation();
  }, [open, settle, offset]);

  const pan = useMemo(() => PanResponder.create({
    onMoveShouldSetPanResponderCapture: (_, { dx, dy }) =>
      !busy && Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy) * 1.5 && (dx < 0 || open),
    onPanResponderGrant: () => {
      if (!open) onReveal(null);
      start.current = open ? -actionWidth : 0;
      offset.stopAnimation(value => { start.current = value; });
    },
    onPanResponderMove: (_, { dx }) => {
      offset.setValue(Math.max(-actionWidth, Math.min(0, start.current + dx)));
    },
    onPanResponderRelease: (_, { dx, vx }) => {
      const revealed = Math.abs(vx) > 0.5 ? vx < 0 : start.current + dx < -actionWidth * 0.45;
      onReveal(revealed ? id : null);
      if (revealed === open) settle(revealed);
    },
    onPanResponderTerminationRequest: () => true,
    onPanResponderTerminate: () => settle(open),
  }), [actionWidth, busy, id, offset, onReveal, open, settle]);

  return (
    <View style={[s.clip, featured && s.rounded]}>
      <View pointerEvents={open ? 'auto' : 'none'} accessibilityElementsHidden={!open}
        importantForAccessibility={open ? 'auto' : 'no-hide-descendants'}
        style={[s.shelf, { width: actionWidth }]}>
        <Pressable accessibilityRole="button" accessibilityLabel={`Archive ${title}`}
          disabled={busy || !open} accessibilityState={{ disabled: busy || !open }}
          onPress={() => onArchive(id)} style={({ pressed }) => [s.archive, pressed && s.pressed]}>
          <Text style={s.archiveText}>Archive</Text>
        </Pressable>
      </View>
      <Animated.View {...pan.panHandlers} style={[s.foreground, featured ? s.featured : s.ordinary,
        { transform: [{ translateX: offset }] }]}>
        <Animated.View style={[!stackActions && s.horizontal, { marginLeft: contentInset }]}>
          <View style={!stackActions && s.content}>{children}</View>
          <Pressable accessibilityRole="button" accessibilityLabel={`${open ? 'Hide' : 'Show'} actions for ${title}`}
            accessibilityState={{ expanded: open, disabled: busy }} disabled={busy}
            onPress={() => onReveal(open ? null : id)}
            style={({ pressed }) => [s.toggle, stackActions && s.stackedToggle, pressed && s.pressed]}>
            <Text style={s.actionLabel}>{open ? 'Close' : 'Actions'}</Text>
          </Pressable>
        </Animated.View>
      </Animated.View>
    </View>
  );
}

const s = StyleSheet.create({
  clip: { overflow: 'hidden', backgroundColor: colors.surface },
  rounded: { borderRadius: 20 },
  shelf: { position: 'absolute', right: 0, top: 0, bottom: 0, backgroundColor: colors.accent },
  archive: { flex: 1, minHeight: 44, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 6 },
  archiveText: { color: colors.paper, fontSize: 16, fontWeight: '700', textAlign: 'center' },
  foreground: { backgroundColor: colors.surface, paddingHorizontal: 16 },
  horizontal: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  featured: { paddingHorizontal: 21 },
  ordinary: { borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.line },
  content: { flex: 1 },
  toggle: { minHeight: 44, minWidth: 44, flexShrink: 1, maxWidth: '38%', justifyContent: 'center', alignItems: 'center' },
  stackedToggle: { alignSelf: 'flex-start', maxWidth: '100%' },
  actionLabel: { color: colors.accent, fontSize: 15, fontWeight: '600' },
  pressed: { opacity: 0.68 },
});
