# frozen_string_literal: true

require 'minitest/autorun'
require 'calmlens/testing'
require_relative 'contract_fixtures'

# The mock CDN reads selectors as the CDN does (packages/shared/src/TransformSelector.ts): each
# selector of testdata/transform-options.json back to options that write it, and list items
# (`overlays.0.asset`) into lists.
class ContractTransformSelectorTest < Minitest::Test
  include ContractFixtures

  RULES = CalmLens.const_get(:TransformRules)
  TRANSFORMS = CalmLens.const_get(:Transforms)

  def test_mock_cdn_reads_every_selector_back
    fixture('transform-options')['cases'].each do |item|
      _lens, options = RULES.parse_selector(item['selector'])
      assert_equal item['selector'], TRANSFORMS.serialize(options)
    end
  end

  def test_mock_cdn_reads_list_items_into_a_list_in_index_order
    assert_equal [nil, { 'overlays' => [{ 'asset' => 'a' }, { 'color' => '#fff', 'text' => 'Hi' }] }],
                 RULES.parse_selector('overlays.1.text=Hi,overlays.0.asset=a,overlays.1.color=FFF')
  end

  def test_mock_cdn_refuses_malformed_list_items
    ['overlays.1.asset=a', 'overlays.0.asset=a,overlays.2.asset=b', 'overlays.00.asset=a',
     'overlays.0.asset=a,overlays.name=b', 'overlays.0=a', '0.asset=a'].each do |selector|
      assert_raises(ArgumentError, selector) { RULES.parse_selector(selector) }
    end
  end
end
