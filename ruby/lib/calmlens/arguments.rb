# frozen_string_literal: true

module CalmLens
  # Checks the arguments of the SDK's public methods before they run, so a call Ruby itself would
  # refuse, such as options passed as a positional Hash (`ensure_lenses([...])`) or a missing
  # argument, raises {InvalidArgumentError} (`sdk/invalid-argument`) like any other bad option.
  # @api private
  module Arguments
    module_function

    # Prepends to `klass` a check of the arguments of each public method it defines itself that
    # takes any.
    def guard(klass)
      checks = Module.new
      originals = {}
      klass.public_instance_methods(false).each do |name|
        parameters = klass.instance_method(name).parameters
        next if parameters.empty?

        originals[name] = parameters
        checks.define_method(name) do |*positional, **keywords, &block|
          Arguments.check(name, parameters, positional, keywords)
          super(*positional, **keywords, &block)
        end
      end
      checks.define_singleton_method(:parameters_of) { |name| originals[name] }
      klass.prepend(checks)
    end

    # The parameters `object`'s method `name` declares, as `Method#parameters` gives them for the
    # method itself rather than its check.
    def parameters(object, name)
      object.class.ancestors.each do |ancestor|
        found = ancestor.respond_to?(:parameters_of) && ancestor.parameters_of(name)
        return found if found
      end
      object.method(name).parameters
    end

    # Raises InvalidArgumentError unless a method with `parameters` accepts these arguments.
    def check(name, parameters, positional, keywords)
      kinds = parameters.group_by(&:first).transform_values { |list| list.map(&:last) }
      takes_keywords = kinds.key?(:key) || kinds.key?(:keyreq) || kinds.key?(:keyrest)
      # Keywords given to a method that takes none arrive as a positional Hash.
      count = positional.size + (takes_keywords || keywords.empty? ? 0 : 1)
      check_count(name, kinds, count)
      return unless takes_keywords

      missing = kinds.fetch(:keyreq, []) - keywords.keys
      raise Internal.invalid("#{name}: missing keyword#{'s' if missing.size > 1}: #{missing.map(&:inspect).join(', ')}") if missing.any?
      return if kinds.key?(:keyrest)

      unknown = keywords.keys - kinds.fetch(:key, []) - kinds.fetch(:keyreq, [])
      raise Internal.invalid("#{name}: unknown keyword#{'s' if unknown.size > 1}: #{unknown.map(&:inspect).join(', ')}") if unknown.any?
    end

    def check_count(name, kinds, count)
      least = kinds.fetch(:req, []).size
      most = kinds.key?(:rest) ? nil : least + kinds.fetch(:opt, []).size
      return if count >= least && (most.nil? || count <= most)

      expected = if most.nil? then "at least #{least}"
                 elsif least == most then least.to_s
                 else
                   "#{least} to #{most}"
                 end
      hint = most&.zero? ? ': pass its options as keywords' : ''
      raise Internal.invalid("#{name}: wrong number of positional arguments (given #{count}, expected #{expected})#{hint}")
    end
  end
end
