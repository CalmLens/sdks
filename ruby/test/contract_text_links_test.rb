# frozen_string_literal: true

require 'minitest/autorun'
require 'calmlens/testing'
require_relative 'contract_fixtures'

# The links the mock lists for a text asset, which the API's own link detection found in each text
# of testdata/text-links.json (packages/sdk-contract/mockTextLinks.ts).
class ContractTextLinksTest < Minitest::Test
  include ContractFixtures

  def test_text_links_match_the_api
    fixture('text-links')['cases'].each do |text_case|
      assert_equal text_case['links'], CalmLens::Testing::TextLinks.links(text_case['text']), text_case['text'].inspect
    end
  end
end
