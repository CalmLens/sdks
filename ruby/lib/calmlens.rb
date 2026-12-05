# frozen_string_literal: true

# CalmLens server-side SDK: moderation, uploads, events, webhooks and CDN delivery.
# Start with {CalmLens::ServerClient}; see {CalmLens::Webhooks} to receive deliveries.
module CalmLens
end

require_relative 'calmlens/version'
require_relative 'calmlens/error_codes'
require_relative 'calmlens/errors'
require_relative 'calmlens/server_timing'
require_relative 'calmlens/model'
require_relative 'calmlens/models'
require_relative 'calmlens/option_keys'
require_relative 'calmlens/transform_schema'
require_relative 'calmlens/upload_mime_types'
require_relative 'calmlens/internal'
require_relative 'calmlens/arguments'
require_relative 'calmlens/request_options'
require_relative 'calmlens/transforms'
require_relative 'calmlens/transform_rules'
require_relative 'calmlens/response'
require_relative 'calmlens/transport'
require_relative 'calmlens/upload_body'
require_relative 'calmlens/session'
require_relative 'calmlens/resource'
require_relative 'calmlens/assets'
require_relative 'calmlens/folders'
require_relative 'calmlens/hash_lists'
require_relative 'calmlens/policies'
require_relative 'calmlens/text'
require_relative 'calmlens/upload_tokens'
require_relative 'calmlens/events'
require_relative 'calmlens/cdn'
require_relative 'calmlens/lenses'
require_relative 'calmlens/project_configuration'
require_relative 'calmlens/server_client'
require_relative 'calmlens/webhooks'

# Arguments Ruby itself would refuse raise InvalidArgumentError, as other bad options do.
[CalmLens::ServerClient, *CalmLens::Resource.subclasses, CalmLens::Webhooks.singleton_class].each do |target|
  CalmLens::Arguments.guard(target)
end
