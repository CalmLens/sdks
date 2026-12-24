# frozen_string_literal: true

module CalmLens
  # The CDN's checks beyond the schema that a transform can be drawn (validateTransformOptions):
  # overlay text the fonts can draw, and colour options that are colours. The mock CDN refuses
  # them as `transform-options/invalid` and the mock API refuses a lens with them.
  # @api private
  module TransformDrawing
    module_function

    # A colour: hex RGB or RGBA (3, 4, 6 or 8 digits), the `#` optional, or `transparent`.
    COLOUR = /\A#?(?:\h{3}|\h{4}|\h{6}|\h{8})\z/
    LATIN_EXT_A_CHARACTERS = 'ĀāĂăĄąĆćČčĎďĒēĘęĚěĞğĪīİıŁłŃńŇňŌōŐőŒœŘřŚśŞşŠšŤťŪūŮůŰűŹźŻżŽž'
    # The characters overlay text may use, which every overlay font draws: printable ASCII,
    # Latin-1 less the soft hyphen, common Central/Eastern European Latin Extended-A letters, and
    # common punctuation.
    OVERLAY_CHARACTERS = Set.new(
      (0x20..0x7e).map { |code| code.chr(Encoding::UTF_8) } +
      (0xa0..0xff).reject { |code| code == 0xad }.map { |code| code.chr(Encoding::UTF_8) } +
      LATIN_EXT_A_CHARACTERS.chars +
      '‘’‚“”„–—…•€™‹›'.chars
    ).freeze
    COLOUR_MESSAGE = 'Use a hex colour, such as `ff0000`, `ff000080` with alpha, or `transparent`.'

    # Each field the checks refuse (dotted, list items by index), with the API's message.
    # @return [Array<Array(String, String)>]
    def issues(options)
      return [] unless options.is_a?(Hash)

      found = []
      overlays = option(options, 'overlays')
      (overlays.is_a?(Array) ? overlays : []).each_with_index do |overlay, index|
        text = overlay.is_a?(Hash) ? option(overlay, 'text') : nil
        unsupported = if text.is_a?(String)
                        text.chars.uniq.reject { |character| character == "\n" || OVERLAY_CHARACTERS.include?(character) }
                      else
                        []
                      end
        next if unsupported.empty?

        characters = unsupported.map { |character| JSON.generate(character) }.join(', ')
        found << ["overlays.#{index}.text",
                  "The overlay fonts can't draw #{characters}. Use Western European (Latin-1) letters, digits and common punctuation."]
      end
      Transforms::COLOUR_KEYS.each do |key|
        colour_values(options, key.split('.'), []).each do |field, value|
          found << [field, COLOUR_MESSAGE] if value.is_a?(String) && value != 'transparent' && !COLOUR.match?(value)
        end
      end
      found
    end

    # The values at a COLOUR_KEYS key's parts (`*` for each item of a list), with their dotted fields.
    def colour_values(value, parts, path)
      return [[path.join('.'), value]] if parts.empty?

      part, *rest = parts
      if part == '*'
        return [] unless value.is_a?(Array)

        return value.each_with_index.flat_map { |item, index| colour_values(item, rest, path + [index.to_s]) }
      end
      return [] unless value.is_a?(Hash)

      child = option(value, part)
      child.nil? ? [] : colour_values(child, rest, path + [part])
    end

    # An option of a Hash keyed by Strings or Symbols.
    def option(hash, name) = hash.key?(name) ? hash[name] : hash[name.to_sym]
  end
  private_constant :TransformDrawing

  # The CDN's rules for transforms: options checked against the image transform schema
  # (Internal::TRANSFORM_OPTIONS_SCHEMA), and selectors read as the CDN reads them. Only the mock
  # CDN uses them: the real client leaves these checks to the CDN.
  # @api private
  module TransformRules
    module_function

    # Checks transform options against the image transform schema, as the CDN does, and returns
    # the dotted keys it doesn't know and those whose values it refuses (or that are required and
    # missing), or that TransformDrawing refuses. nil options are left out of a selector, so they
    # are not checked.
    # @return [Array(Array<String>, Array<String>)] the unknown keys and the invalid keys
    def check(options)
      unknown = []
      invalid = []
      check_rule(Internal::TRANSFORM_OPTIONS_SCHEMA, options, '', unknown, invalid)
      [unknown, invalid | TransformDrawing.issues(options).map(&:first)]
    end

    def check_rule(schema, value, key, unknown, invalid)
      rule = schema.key?('oneOf') ? schema['oneOf'].find { |branch| rule_type?(branch['type'], value) } : schema
      return invalid << key unless rule && rule_allows?(rule, value)
      return check_items(rule, value, key, unknown, invalid) if rule['type'] == 'array'
      return unless rule['type'] == 'object'

      path = ->(name) { key.empty? ? name : "#{key}.#{name}" }
      entries = value.to_h { |name, item| [name.to_s, item] }
      rule.fetch('required', []).each { |name| invalid << path.call(name) if entries[name].nil? }
      entries.keys.sort.each do |name|
        next if entries[name].nil?

        child = rule.fetch('properties', {})[name]
        child ? check_rule(child, entries[name], path.call(name), unknown, invalid) : unknown << path.call(name)
      end
    end

    # Checks each item of a list under its index (`overlays.0.asset`).
    def check_items(rule, items, key, unknown, invalid)
      items.each_with_index { |item, index| check_rule(rule['items'], item, "#{key}.#{index}", unknown, invalid) }
    end

    def rule_allows?(rule, value)
      rule_type?(rule['type'], value) &&
        (!rule.key?('enum') || rule['enum'].include?(value)) &&
        (!rule.key?('minimum') || value >= rule['minimum']) &&
        (!rule.key?('maximum') || value <= rule['maximum']) &&
        (!rule.key?('maxItems') || value.length <= rule['maxItems'])
    end

    def rule_type?(type, value)
      case type
      when 'object' then value.is_a?(Hash)
      when 'array' then value.is_a?(Array)
      when 'string' then value.is_a?(String)
      when 'boolean' then [true, false].include?(value)
      when 'number' then value.is_a?(Integer) || (value.is_a?(Float) && value.finite?)
      when 'integer' then value.is_a?(Integer) || (value.is_a?(Float) && value.finite? && value == value.floor)
      else true
      end
    end

    NUMBER = /\A-?(?:0|[1-9]\d*)(?:\.\d+)?\z/
    # Options that are text even when it reads as a number, such as `aspectRatio=1.5`.
    TEXT_KEYS = %w[overlays.*.text pages aspectRatio].freeze
    LENS = /\A[a-z0-9-]{1,50}\z/

    # Reads a CDN selector, the path text after the resource as sent (still percent-encoded), as the
    # CDN does: an optional first `@lens`, then `key=value` options with dotted keys for nested ones
    # and a list item's index for an item of a list (`overlays.0.asset`, numbered from 0 with none
    # missing; a bare key is `true`). Values are numbers, `true`, `false`, hex colours (`#` added) for colour
    # options, or text. Raises ArgumentError on anything the CDN refuses as `transform/invalid`.
    # Used by the mock CDN.
    # @return [Array(String, Hash)] the lens and the options, each nil when absent
    def parse_selector(selector)
      return [nil, nil] if selector.empty?
      raise ArgumentError, "Invalid transform selector #{selector.inspect}" if selector.include?('/')

      entries = selector.split(',', -1)
      lens = nil
      if entries.first.start_with?('@')
        lens = selector_text(entries.shift.delete_prefix('@'), selector)
        raise ArgumentError, "Invalid transform selector #{selector.inspect}" unless lens.match?(LENS)
      end
      return [lens, nil] if entries.empty?

      options = {}
      entries.each { |entry| add_selector_entry(options, entry, selector) }
      [lens, selector_lists(options, selector)]
    end

    # Makes each Hash keyed by indexes a list: indexes only, numbered from 0, each item a Hash.
    def selector_lists(options, selector)
      options.each do |name, value|
        next unless value.is_a?(Hash)

        selector_lists(value, selector)
        names = value.keys
        next unless names.any? { |child| child.match?(Transforms::INDEX_PART) }

        indexes = names.map { |child| child.match?(Transforms::INDEX_PART) ? Integer(child, 10) : -1 }.sort
        items = indexes.each_with_index.map { |index, position| index == position && value[index.to_s] }
        raise ArgumentError, "Invalid transform selector #{selector.inspect}" unless items.all?(Hash)

        options[name] = items
      end
    end

    def add_selector_entry(options, entry, selector)
      fail = -> { ArgumentError.new("Invalid transform selector #{selector.inspect}") }
      raise fail.call if entry.empty? || entry.start_with?('@')

      key, separator, text = entry.partition('=')
      parts = key.split('.', -1)
      raise fail.call unless parts.first.match?(Transforms::OPTION_NAME) &&
                             parts.all? { |part| part.match?(Transforms::OPTION_NAME) || part.match?(Transforms::INDEX_PART) }

      value = separator.empty? || selector_value(key, selector_text(text, selector))
      raise fail.call if value == ''

      target = parts[0..-2].reduce(options) do |current, part|
        raise fail.call unless current[part].nil? || current[part].is_a?(Hash)

        current[part] ||= {}
      end
      raise fail.call if target.key?(parts.last)

      target[parts.last] = value
    end

    def selector_value(key, text)
      return text if text.empty? || TEXT_KEYS.include?(Transforms.colour_key(key))
      if Transforms::COLOUR_KEYS.include?(Transforms.colour_key(key)) && Transforms::HEX_COLOUR.match?("##{text}")
        return "##{text.downcase}"
      end
      return text.include?('.') ? Float(text) : Integer(text, 10) if text.match?(NUMBER)
      return text == 'true' if %w[true false].include?(text)

      text
    end

    # Percent-decodes selector text, refusing malformed escapes and text that isn't UTF-8.
    def selector_text(text, selector)
      decoded = text.b.gsub(/%(\h\h)/n) { Regexp.last_match(1).hex.chr }.force_encoding(Encoding::UTF_8)
      raise ArgumentError, "Invalid transform selector #{selector.inspect}" if text.match?(/%(?!\h\h)/) || !decoded.valid_encoding?

      decoded
    end
  end
  private_constant :TransformRules
end
