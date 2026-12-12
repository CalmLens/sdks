# frozen_string_literal: true

# The plugin's logic that runs without Discourse: decisions, parts, external IDs, CalmLens calls and
# webhook verification. plugin.rb loads it, and test/ tests it on its own.
module DiscourseCalmLens
  PLUGIN_NAME = "discourse-calmlens"
end

require_relative "discourse_calmlens/outcome"
require_relative "discourse_calmlens/parts"
require_relative "discourse_calmlens/external_id"
require_relative "discourse_calmlens/moderator"
require_relative "discourse_calmlens/webhook"
