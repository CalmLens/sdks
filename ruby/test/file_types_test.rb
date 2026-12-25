# frozen_string_literal: true

require 'minitest/autorun'
require 'calmlens'
require 'calmlens/testing'

# The shared cases of upload-mime-types.json: which files each file type names, and whose limit applies.
class FileTypesTest < Minitest::Test
  FILE_TYPES = CalmLens.const_get(:Internal)::FileTypes
  CASES = JSON.parse(File.read(File.expand_path('../testdata/upload-mime-types.json', __dir__)))['fileTypes']

  def test_file_types_match_as_the_api_does
    CASES['matches'].each do |item|
      type = item['type']
      assert FILE_TYPES.valid?(type), type
      assert_equal item['contentTypes'], CASES['contentTypes'].select { |mime| FILE_TYPES.match?(type, mime) }, type
    end
    assert_empty(CASES['invalid'].select { |type| FILE_TYPES.valid?(type) })
  end

  def test_the_closest_file_type_sets_the_limit
    limits = CASES['limits'].to_a
    [limits, limits.reverse].each do |ordered|
      found = CASES['contentTypes'].to_h { |mime| [mime, FILE_TYPES.largest([*ordered, ['image/png', nil]], mime)] }
      assert_equal CASES['limitByContentType'], found
    end
  end
end
