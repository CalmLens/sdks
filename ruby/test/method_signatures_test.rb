# frozen_string_literal: true

require 'minitest/autorun'
require 'prism'
require 'calmlens'
require 'calmlens/testing'

# Every public SDK method reports the signature its `def` declares through `Method#parameters`
# and `arity`, so introspection, IRB and tools that read signatures see the real ones, not a
# wrapper's catch-all `(*args, **options, &block)`.
class MethodSignaturesTest < Minitest::Test
  # The loaded library's directory.
  LIB = File.expand_path('..', File.dirname(Object.const_source_location('CalmLens::ServerClient').first))

  def test_public_methods_report_the_parameters_their_definitions_declare
    client = CalmLens::ServerClient.new(api_key: 'clsk_test', project_id: 'project-1')
    mock = CalmLens::MockServerClient.new
    receivers = [client, mock, CalmLens::Webhooks, *resources(client), *resources(mock)]
    checked = 0
    receivers.each do |receiver|
      receiver.public_methods.each do |name|
        method = receiver.method(name)
        file, line = method.source_location
        next unless file&.start_with?(LIB)

        definition = definition(file, line, name)
        # Readers (attr_reader) have no def and take nothing; a wrapper always takes arguments.
        expected = definition ? declared(definition) : []
        assert_equal expected, method.parameters, "#{method.owner}##{name} (#{file}:#{line})"
        checked += 1
      end
    end
    # The client, the mock, their resources and Webhooks hold hundreds of methods.
    assert_operator checked, :>, 200
  end

  def test_a_resource_method_reports_its_id_and_options
    method = CalmLens::MockServerClient.new.assets.method(:retrieve)
    assert_equal [%i[req asset_id], %i[keyrest options]], method.parameters
    assert_equal(-2, method.arity)
  end

  private

  def resources(client)
    client.instance_variables.map { |name| client.instance_variable_get(name) }.grep(CalmLens::Resource)
  end

  # The def at `line` of `file` named `name`, or nil.
  def definition(file, line, name)
    @trees ||= {}
    tree = @trees[file] ||= Prism.parse_file(file).value
    find(tree) { |node| node.is_a?(Prism::DefNode) && node.name == name && node.location.start_line == line }
  end

  def find(node, &)
    return node if yield(node)

    node.compact_child_nodes.each do |child|
      found = find(child, &)
      return found if found
    end
    nil
  end

  # The parameters a def declares, as Method#parameters lists them.
  def declared(definition)
    parameters = definition.parameters
    return [] if parameters.nil?

    [*parameters.requireds.map { |node| [:req, node.name] },
     *parameters.optionals.map { |node| [:opt, node.name] },
     *rest(parameters.rest),
     *parameters.posts.map { |node| [:req, node.name] },
     *parameters.keywords.map { |node| [node.is_a?(Prism::RequiredKeywordParameterNode) ? :keyreq : :key, node.name] },
     *keyword_rest(parameters.keyword_rest),
     *(parameters.block ? [[:block, parameters.block.name || :&]] : [])]
  end

  def rest(node)
    case node
    when Prism::RestParameterNode then [[:rest, node.name || :*]]
    when nil, Prism::ImplicitRestNode then []
    else raise "unexpected rest #{node.class}"
    end
  end

  def keyword_rest(node)
    case node
    when Prism::KeywordRestParameterNode then [[:keyrest, node.name || :**]]
    when Prism::NoKeywordsParameterNode then [[:nokey]]
    when Prism::ForwardingParameterNode then [%i[rest *], %i[keyrest **], %i[block &]]
    when nil then []
    else raise "unexpected keyword rest #{node.class}"
    end
  end
end
