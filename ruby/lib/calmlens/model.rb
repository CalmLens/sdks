# frozen_string_literal: true

require 'json'

module CalmLens
  # What the API answered to the request that returned a result: its HTTP status, its headers
  # (lowercase names), its `X-Request-Id`, the `Idempotency-Key` the request carried (nil without
  # one), its parsed `Server-Timing` header ({CalmLens::ServerTiming}, or nil) and the client-side
  # overhead in milliseconds (`client_overhead_ms`, or nil without `server_timing`). Quote the
  # request ID when contacting support.
  LastResponse = Data.define(:status, :headers, :request_id, :idempotency_key, :server_timing, :client_overhead_ms) do
    def initialize(status:, headers:, request_id:, idempotency_key:, server_timing: nil, client_overhead_ms: nil)
      super
    end
  end

  # A read-only API object, such as an {Asset} or a {Folder}. Every result is one.
  #
  # Fields have snake_case readers (`asset.classification.moderation.decision`) and can also be read
  # with `[]`, by the reader's Symbol or the API's camelCase String. A field the API added after this
  # release has no reader but is kept: read it with `[]` and it appears in {#to_h}. Records whose
  # keys are data, such as `categories` (keyed by category) and `metadata` values, are frozen Hashes
  # with the API's String keys. A reader returns nil both for a field the API left out and for a
  # null one; {#key?} tells them apart.
  #
  #   case asset
  #   in { classification: { moderation: { status: 'allowed' } } } then publish(asset)
  #   end
  class Model
    DIGIT_NAMES = %w[zero one two three four five six seven eight nine].freeze
    private_constant :DIGIT_NAMES

    # The model classes, generated from the API's schemas in lib/calmlens/models.rb.
    @fields = {}.freeze

    class << self
      # The fields this class declares: reader => [API key, conversion].
      # @api private
      attr_reader :fields

      # The reader name of an API key: `projectId` → `project_id`, `self-harm` → `self_harm`, and a
      # digit, such as a rating count's `1`, its word (`one`), as the other SDKs name it.
      # @api private
      def field_name(key)
        name = key.to_s
        return DIGIT_NAMES[name.to_i] if name.match?(/\A\d\z/)

        name.gsub(/([a-z\d])([A-Z])/, '\1_\2').tr('-', '_').downcase
      end

      # Declares the fields of a generated class and their readers. A field whose name is already a
      # public method (`hash`) has no reader; read it with `[]`.
      # @api private
      def declare(fields)
        @fields = fields.freeze
        fields.each_key do |name|
          define_method(name) { @values[name] } unless method_defined?(name)
        end
      end

      # Converts a JSON value for a field: a model, an Array or Hash of them, or a frozen value.
      # @api private
      def convert(conversion, value)
        case conversion
        in [:model, name] then value.is_a?(Hash) ? CalmLens.const_get(name).new(value) : frozen(value)
        in [:array, inner] then value.is_a?(Array) ? value.map { |item| convert(inner, item) }.freeze : frozen(value)
        in [:map, inner] then value.is_a?(Hash) ? value.to_h { |key, item| [key, convert(inner, item)] }.freeze : frozen(value)
        else frozen(value)
        end
      end

      # A deep-frozen copy of a JSON value.
      # @api private
      def frozen(value)
        case value
        when Hash then value.to_h { |key, item| [key.frozen? ? key : key.dup.freeze, frozen(item)] }.freeze
        when Array then value.map { |item| frozen(item) }.freeze
        when String then value.frozen? ? value : value.dup.freeze
        else value
        end
      end

      # A value back in the API's JSON form.
      # @api private
      def wire(value)
        case value
        when Model then value.to_h
        when Array then value.map { |item| wire(item) }
        when Hash then value.transform_values { |item| wire(item) }
        else value
        end
      end
    end

    # The response that returned this result, or nil for an object inside one.
    # @return [LastResponse, nil]
    attr_reader :last_response

    # @param values [Hash{String => Object}] the API's JSON object
    # @param last_response [LastResponse, nil]
    def initialize(values, last_response: nil)
      raise InvalidResponseError.new(SdkErrorCodes::INVALID_RESPONSE, "Expected an object for #{self.class}") unless values.is_a?(Hash)

      @last_response = last_response
      @values = {}
      @keys = {}
      fields = self.class.fields
      values.each do |key, value|
        name = Model.field_name(key).to_sym
        @keys[name] = key.to_s.frozen? ? key.to_s : key.to_s.dup.freeze
        @values[name] = Model.convert(fields.dig(name, 1), value)
      end
      @values.freeze
      @keys.freeze
      freeze
    end

    # The value of a field, by reader name (`:project_id`) or API key (`'projectId'`), or nil.
    def [](key) = @values[name_of(key)]

    # The value at a path of fields, as Hash#dig and Struct#dig read one:
    # `asset.dig(:classification, :moderation, :decision)`. Array indexes and map keys work too.
    def dig(key, *rest)
      value = self[key]
      rest.empty? || value.nil? ? value : value.dig(*rest)
    end

    # The value of a field, as Hash#fetch reads one: a field the API didn't send returns the block's
    # value or `default`, or raises KeyError. A field sent as null returns nil.
    #   asset.fetch(:external_id, '') # => '' when the API sent no external ID
    def fetch(key, *default)
      raise ArgumentError, "wrong number of arguments (given #{default.size + 1}, expected 1..2)" if default.size > 1

      name = name_of(key)
      return @values[name] if @values.key?(name)
      return yield(key) if block_given?
      return default.first unless default.empty?

      raise KeyError.new("key not found: #{key.inspect}", receiver: self, key: key)
    end

    # The values of several fields, by reader name or API key.
    def values_at(*keys) = keys.map { |key| self[key] }

    # Whether the API sent the field, even as null.
    def key?(key) = @values.key?(name_of(key))

    # The fields the API sent, as reader names.
    def keys = @values.keys

    # The object in the API's JSON form: camelCase String keys, every field the API sent.
    # @return [Hash{String => Object}]
    def to_h = @keys.to_h { |name, key| [key, Model.wire(@values[name])] }

    # The fields by reader name, for pattern matching (`in { status: 'allowed' }`).
    def deconstruct_keys(keys) = keys ? @values.slice(*keys) : @values

    def to_json(*) = to_h.to_json(*)

    def ==(other) = other.instance_of?(self.class) && other.to_h == to_h
    alias eql? ==

    def hash = [self.class, to_h].hash

    def inspect
      fields = @values.map { |name, value| "#{name}=#{value.inspect}" }
      "#<#{self.class.name} #{fields.join(', ')}>"
    end

    def pretty_print(printer) = printer.text(inspect)

    private

    def name_of(key) = key.is_a?(Symbol) && @values.key?(key) ? key : Model.field_name(key).to_sym
  end

  # A result that holds a list of `items`, such as {Assets#search}'s. Enumerating it yields the items.
  #
  #   client.assets.search(query: 'red bicycle').map { |item| [item.asset.id, item.score] }
  class ItemList < Model
    include Enumerable

    # The result in the API's JSON form, as for any model (not Enumerable#to_h).
    def to_h = Model.instance_method(:to_h).bind_call(self)

    # Yields each item.
    def each(&)
      return enum_for(:each) unless block_given?

      items_list.each(&)
      self
    end

    # Whether there are no items.
    def empty? = items_list.empty?

    private

    def items_list
      value = self[:items]
      raise InvalidResponseError.new(SdkErrorCodes::INVALID_RESPONSE, "#{self.class} has no items") unless value.is_a?(Array)

      value
    end
  end

  # One page of a list, such as {Assets#list}'s. Enumerating it yields this page's items;
  # {#auto_paging_each} fetches the following pages as it goes, with the same options.
  #
  #   client.assets.list(page_size: 100).auto_paging_each { |asset| index(asset) }
  class Page < ItemList
    # @api private
    # @param fetch [Proc, nil] fetches the page after a cursor, with the options of this one
    # @param cursor [String, nil] the cursor this page was fetched with
    def initialize(values, fetch: nil, cursor: nil, last_response: nil)
      @fetch = fetch
      @cursor = cursor
      super(values, last_response: last_response)
    end

    # Whether there is a page after this one.
    def next_page?
      cursor = self[:next_cursor]
      self[:has_more] == true && cursor.is_a?(String) && !cursor.empty? && !empty?
    end

    # The page after this one, fetched with this page's options; an empty page when there is none.
    def next_page
      return _ = self.class.new({ 'items' => [], 'hasMore' => false, 'nextCursor' => self[:next_cursor] }) unless next_page? && @fetch

      @fetch.call(self[:next_cursor])
    end

    # Yields this page and each one after it, fetching them as needed. Raises `sdk/invalid-response`
    # (with `details['cursor']`) instead of repeating pages when the API hands back a cursor it
    # already returned.
    def each_page
      return enum_for(:each_page) unless block_given?

      page = self
      sent = [@cursor].compact
      loop do
        following = page.next_page?
        if following
          cursor = page[:next_cursor]
          if sent.include?(cursor)
            raise InvalidResponseError.new(SdkErrorCodes::INVALID_RESPONSE,
                                           'The API returned a cursor it had already returned, with more pages to follow',
                                           details: { 'cursor' => cursor })
          end
          sent << cursor
        end
        yield page
        break unless following

        page = page.next_page
      end
      nil
    end

    # Yields every item on this page and the pages after it, fetching them as needed.
    def auto_paging_each(&block)
      return enum_for(:auto_paging_each) unless block

      each_page { |page| page.each(&block) }
    end
  end
end
