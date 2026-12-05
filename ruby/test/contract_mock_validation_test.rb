# frozen_string_literal: true

require 'minitest/autorun'
require 'calmlens'
require 'calmlens/testing'
require_relative 'contract_fixtures'

# mock-validation.json (packages/sdk-contract/mockValidation.ts): the message the mock's validation
# gives each issue is the one the API gives for that request, field, code and value.
class ContractMockValidationTest < Minitest::Test
  extend ContractFixtures

  fixture('mock-validation').fetch('cases').each_with_index do |item, index|
    label = "#{item['operation']} #{item['path']} #{item['code']} #{item['variant']}".downcase.gsub(/[^a-z0-9]+/, '_')
    define_method("test_mock_validation_#{index + 1}_#{label}") do
      value = item.fetch('value', CalmLens::Testing::MockValidation::ABSENT)
      message = CalmLens::Testing::MockValidation.message(item['operation'], item['path'], item['code'], value,
                                                          key: item['key'], variant: item['variant'])
      assert_equal item['message'], message
    end
  end
end
