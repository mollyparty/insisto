import { Image, StyleSheet, Text, View } from 'react-native';
import { SvgUri } from 'react-native-svg';
import { colors } from './ui';

const source = require('./assets/4.svg');

export function BrandLockup() {
  const uri = Image.resolveAssetSource(source)?.uri;
  const fallback = <Text accessible={false} style={s.fallback}>Insisto</Text>;
  return (
    <View accessible accessibilityRole="image" accessibilityLabel="Insisto" style={s.frame}>
      {uri ? <SvgUri uri={uri} width={156} height={156} style={s.art} fallback={fallback}
        accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" /> : fallback}
    </View>
  );
}

const s = StyleSheet.create({
  frame: { width: 140, height: 42, overflow: 'hidden', justifyContent: 'center' },
  // Crop the transparent margins. Keep the original square viewport for its SVG mask.
  art: { position: 'absolute', left: -13, top: -57 },
  fallback: { fontSize: 22, fontWeight: '700', color: colors.accent },
});
