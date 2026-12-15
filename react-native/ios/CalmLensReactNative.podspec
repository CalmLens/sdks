require 'json'

package = JSON.parse(File.read(File.join(__dir__, '..', 'package.json')))

# The CalmLens Swift package's sources (CalmLens and CalmLensUI) are copied into vendor/ when the
# package is packed (scripts/vendor-swift.mjs), so the app builds them with this pod.
Pod::Spec.new do |s|
  s.name           = 'CalmLensReactNative'
  s.version        = package['version']
  s.summary        = package['description']
  s.description    = package['description']
  s.license        = package['license']
  s.author         = 'CalmLens'
  s.homepage       = package['homepage']
  s.platforms      = { :ios => '16.4' }
  s.swift_version  = '6.0'
  s.source         = { git: 'https://github.com/CalmLens/sdks.git' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  s.source_files = '*.swift', 'vendor/**/*.swift'
  s.resource_bundles = { 'CalmLensUI' => ['vendor/CalmLensUI/Resources/ui-messages.json'] }
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'SWIFT_COMPILATION_MODE' => 'wholemodule',
    'OTHER_SWIFT_FLAGS' => '$(inherited) -package-name CalmLensReactNative'
  }
end
