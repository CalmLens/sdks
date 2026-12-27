require 'yaml'

pubspec = YAML.load_file(File.join(__dir__, '..', 'pubspec.yaml'))

# The CalmLens Swift package's sources (CalmLens and CalmLensUI) are copied into Vendor by
# scripts/vendor-swift.mjs, so the app builds them with this pod.
Pod::Spec.new do |s|
  s.name           = 'calmlens'
  s.version        = pubspec['version']
  s.summary        = pubspec['description']
  s.homepage       = pubspec['homepage']
  s.license        = { :file => '../LICENSE' }
  s.author         = 'CalmLens'
  s.source         = { :path => '.' }
  s.platform       = :ios, '16.4'
  s.swift_version  = '6.0'
  s.source_files   = 'calmlens/Sources/calmlens/**/*.swift'
  s.resource_bundles = { 'CalmLensUI' => ['calmlens/Sources/calmlens/Vendor/CalmLensUI/Resources/ui-messages.json'] }
  s.dependency 'Flutter'
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'EXCLUDED_ARCHS[sdk=iphonesimulator*]' => 'i386',
    'SWIFT_COMPILATION_MODE' => 'wholemodule',
    'OTHER_SWIFT_FLAGS' => '$(inherited) -package-name calmlens'
  }
end
