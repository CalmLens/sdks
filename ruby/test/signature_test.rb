# frozen_string_literal: true

require 'minitest/autorun'
require 'rbs'
require 'calmlens'
require 'calmlens/testing'

# The RBS signatures in sig/ must resolve and cover the public API that the gem defines.
class SignatureTest < Minitest::Test
  PUBLIC_CLASSES = %w[ServerClient Assets Folders Authors Projects Discussions Threads Posts HashLists Policies Lenses
                      Uploaders MetadataFields ClientTokens Text Events CDN Response Error
                      Model Page LastResponse Event EventPage AssetInfo AssetInfo::Content SignedClientToken
                      MockServerClient MockServerClient::Request MockDecision MockModerationInput
                      MockModerationInput::Content Transport::Request Transport::NetHTTP].freeze
  # Modules whose public API is their module functions.
  PUBLIC_MODULES = %w[TestInputs].freeze

  def self.environment
    @environment ||= begin
      loader = RBS::EnvironmentLoader.new
      loader.add(path: Pathname(File.expand_path('../sig', __dir__)))
      RBS::Environment.from_loader(loader).resolve_type_names
    end
  end

  def builder = RBS::DefinitionBuilder.new(env: self.class.environment)
  def type_name(name) = RBS::TypeName.parse("::CalmLens::#{name}")

  def test_every_public_method_has_a_signature
    PUBLIC_CLASSES.each do |name|
      klass = CalmLens.const_get(name)
      defined = klass.public_instance_methods(false) - Object.public_instance_methods
      defined -= Struct.new(:x).public_instance_methods(false) if klass < Struct
      declared = builder.build_instance(type_name(name)).methods.keys
      assert_empty defined - declared - %i[inspect pretty_print], "#{name} methods without a signature"
    end
    declared = builder.build_singleton(RBS::TypeName.parse('::CalmLens')).methods.keys
    assert_empty CalmLens.singleton_methods - declared, 'CalmLens module functions without a signature'
    PUBLIC_MODULES.each do |name|
      declared = builder.build_singleton(type_name(name)).methods.keys
      assert_empty CalmLens.const_get(name).singleton_methods - declared, "#{name} module functions without a signature"
    end
  end

  def test_signatures_resolve_every_type_they_name
    env = self.class.environment
    validator = RBS::Validator.new(env: env)
    env.type_alias_decls.each do |name, entry|
      validator.validate_type(entry.decl.type, context: nil) if name.namespace.path.first == :CalmLens
    end
    PUBLIC_CLASSES.each do |name|
      builder.build_instance(type_name(name)).methods.each_value do |method|
        method.method_types.each { |method_type| method_type.each_type { |type| validator.validate_type(type, context: nil) } }
      end
    end
  end

  def test_error_code_constants_match_the_generated_module
    declared = self.class.environment.constant_decls.keys
                   .select { |name| name.namespace.to_s == '::CalmLens::ErrorCodes::' }.map(&:name)
    assert_equal CalmLens::ErrorCodes.constants.sort, declared.sort
  end

  def test_image_transform_options_input_uses_snake_case_personal_information
    alias_type = self.class.environment.type_alias_decls[RBS::TypeName.parse('::CalmLens::image_transform_options_input')].decl.type
    redact_type = alias_type.all_fields[:redact].first
    assert_includes redact_type.all_fields.keys, :personal_information
    refute_includes redact_type.all_fields.keys, :personalInformation
  end
end
