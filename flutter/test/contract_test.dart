// Every widget in the shared contract, with its options and callbacks. The other SDKs' tests read the
// same file.
import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';

/// Where Flutter differs: another name for an option, or null for one it leaves out.
const _differs = <String, Map<String, String?>>{
  // The asset takes these options itself, as `lens`, `transform`, `widths` and `stream`.
  'CalmLensAsset': {'image': null, 'video': null},
  // The view keeps what's being typed.
  'CalmLensComposer': {'value': null, 'onValueChange': null},
  // The app's own callbacks see their errors.
  'CalmLensChat': {'onError': null},
  'CalmLensReportDialog': {'onError': null},
  'CalmLensReviewQueue': {'onError': null},
  // Uploads end with the app.
  'CalmLensPhotoEditor': {'onError': null, 'background': null, 'filePicker': 'pick'},
};

/// The parameters of a constructor in [source]. A parent's own supply what `super` leaves unsaid.
Map<String, ({bool required, String? value})>? _parameters(String source, String name) {
  final constructor = RegExp('  const $name\\(\\{(.*?)\\}\\)', dotAll: true).firstMatch(source);
  if (constructor == null) return null;
  final parent = RegExp('class $name(?:<[^{]*?>)? extends (\\w+)').firstMatch(source)?[1];
  final inherited = parent == null ? null : _parameters(source, parent);
  return {
    for (final match in RegExp(
      r'(required )?(?:this|super)\.(\w+)(?: = (.*?))?(?:,\s|$)',
    ).allMatches(constructor[1]!))
      match[2]!: (required: match[1] != null, value: match[3] ?? inherited?[match[2]!]?.value),
  };
}

void main() {
  final contract =
      jsonDecode(File('../go/testdata/widget-contract.json').readAsStringSync()) as Map;
  final source = [
    for (final file in Directory('lib/src').listSync().whereType<File>()) file.readAsStringSync(),
  ].join('\n');

  for (final widget in (contract['widgets'] as List).cast<Map<String, Object?>>()) {
    final name = widget['name']! as String;
    test('$name takes what the contract says', () {
      final parameters = _parameters(source, name);
      expect(parameters, isNotNull, reason: '$name has no constructor');
      final missing = <String>[];
      for (final kind in ['props', 'callbacks']) {
        for (final MapEntry(:key, :value) in (widget[kind]! as Map<String, Object?>).entries) {
          final rule = value! as Map<String, Object?>;
          // Flutter shows the same native views as React Native.
          if ((rule['notApplicable'] as Map?)?.containsKey('react-native') ?? false) continue;
          final differs = _differs[name];
          final here = differs != null && differs.containsKey(key) ? differs[key] : key;
          if (here == null) continue;
          final given = parameters![here];
          if (given == null) {
            missing.add(here);
          } else if (rule['required'] == true && !given.required) {
            missing.add('$here (required)');
          } else if (rule['default'] case final num standard) {
            expect(num.tryParse(given.value ?? ''), standard, reason: '$name.$here');
          } else if (rule['default'] case final bool standard) {
            expect(given.value, '$standard', reason: '$name.$here');
          }
        }
      }
      expect(missing, isEmpty);
    });
  }
}
