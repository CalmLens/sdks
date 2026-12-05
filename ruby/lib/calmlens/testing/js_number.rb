# frozen_string_literal: true

module CalmLens
  module Testing
    # Numbers as the API's `z.coerce.number()` fields read them, for the mock's validation.
    # @api private
    module MockJsNumber
      module_function

      # A value as JavaScript's Number reads it: text as a decimal (or 0x/0o/0b) number, empty text
      # as 0, true as 1, false and null as 0, a number as it is and anything else as NaN.
      def read(value)
        case value
        when Numeric then value
        when true then 1
        when false, nil then 0
        when String then read_text(value)
        else Float::NAN
        end
      end

      def read_text(text)
        text = text.gsub(/\A[[:space:]]+|[[:space:]]+\z/, '')
        return 0 if text.empty?
        return text.start_with?('-') ? -Float::INFINITY : Float::INFINITY if text.match?(/\A[+-]?Infinity\z/)
        return Integer(text) if text.match?(/\A0([xX]\h+|[oO][0-7]+|[bB][01]+)\z/)
        return Float::NAN unless text.match?(/\A[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?\z/)

        number = Float(text)
        number.finite? && (number % 1).zero? && number.abs < 2**53 ? number.to_i : number
      end
    end
  end
end
