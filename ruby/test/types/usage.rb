# frozen_string_literal: true

# Type-checked by Steep (see Steepfile), never run: calls every public method the way the README
# does, so a signature that rejects documented usage or loses a response field fails `steep check`.
require 'calmlens'
require 'calmlens/testing'
require 'logger'

client = CalmLens::ServerClient.new(api_key: 'key', project_id: 'project', timeout: 30, max_retry_delay: 4,
                                    app_info: { name: 'my-app', version: '1.2.0', url: 'https://example.com' },
                                    logger: Logger.new($stdout), log_level: 'debug',
                                    on_request: ->(event) { [event[:operation], event[:status], event[:duration_ms]] })
from_env = CalmLens::ServerClient.new

asset = client.text.classify(text: 'Hello', name: 'greeting', external_id: 'post-1',
                             processing_options: { retain_content: true })
decision = asset.classification.moderation.decision
request_id = asset.last_response&.request_id
processing = asset.classification.status
failure = asset.classification.failure_reason
history = asset.classification.moderation.history.map do |entry|
  [entry.type, entry.at, entry.actor.type, entry.actor.name, entry.decision, entry.applied, entry.note]
end
automated = asset.classification.moderation.automated&.decision
decided_by = asset.classification.moderation.decided_by
reviewer_note = asset.classification.moderation.review&.note
regional = asset.classification.moderation.regions.map { |region| [region.region, region.status] }
removal = asset.content.removal_reason
format = asset.content.format
camera = asset.content.metadata&.camera_model
sexual = asset.classification.moderation.automated&.categories&.fetch('sexual', nil)
score = sexual&.score
faces = asset.classification.face_detection&.faces || []
ages = faces.map { |face| face.age_range&.low }
matched_decision = case asset
                   in { classification: { moderation: { decision: 'allowed' | 'limited' } } } then true
                   else false
                   end
raw = asset.to_h['classification']

uploaded = client.assets.create(name: 'photo.jpg', content: { type: 'image/jpeg', data: File.open('photo.jpg', 'rb') },
                                alt_text: 'A backpack',
                                metadata: { 'author' => { 'name' => 'Ada' } }, tags: %w[catalogue backpacks],
                                visibility: 'private',
                                processing_options: { features: { face_detection: { enabled: true, age_estimation: true },
                                                                  ocr: { enabled: true }, streaming: { enabled: true } } },
                                request_options: { idempotency_key: 'upload-1', timeout: 60, headers: { 'X-Trace' => '1' } })
first = client.assets.classify(name: 'big.png', part: { type: 'image/png', base64: 'AAAA', is_final: false },
                               total_size_in_bytes: 12_000_000, total_sha256: 'a' * 64, parallel_parts: true)
open_until = first.upload.expires_at || 0
client.assets.upload_part(first.id, part: { part_number: 2, data: 'bytes', is_final: true, sha256: 'b' * 64 }, wait: false)
client.assets.classify(name: 'page', url: 'https://example.com')
client.assets.create(name: 'avatar', url: 'https://example.com/avatar.png', folder: { path: 'users/123', create_if_missing: true })
post = client.text.classify(text: 'Nice photo!', author_id: 'user-1')
reply = client.text.classify(text: 'Same to you', author_id: 'user-9', context: { items: [{ asset_id: post.id }] })
earlier = reply.context&.items&.map(&:asset_id)
author = reply.author_id

page = client.assets.list(page_size: 20, filter: 'classification.moderation.decision==allowed;folderId==null',
                          sort: '-createdAt,id')
names = page.map(&:name)
more = page.next_page? ? page.next_page.items.size : 0
client.assets.list(filter: 'classification.moderation.decision==blocked').auto_paging_each.map(&:id)
children = client.assets.list_children(uploaded.id, sort: 'createdAt').auto_paging_each.to_a
segments = client.assets.list_timeline(uploaded.id).auto_paging_each.map(&:start_seconds)
results = client.assets.search(query: 'cat', mode: 'semantic', page_size: 5)
matched = results.map { |result| [result.asset.id, result.score, result.matched_fields] }
updated = client.assets.update(uploaded.id, tags: %w[a b], external_id: nil)
client.assets.move(updated.id, folder_id: nil)
client.assets.retry(updated.id)
bundle = client.assets.create(type: 'bundle', name: 'Post', author_id: 'user-7')
bundle_state = [bundle.bundle&.status, bundle.bundle&.expires_at]
client.assets.create(name: 'caption.txt', content: { plain_text: 'Look' }, parent_id: bundle.id)
completed_bundle = client.assets.complete_bundle(bundle.id).bundle&.status
created_bundle = client.assets.create_bundle(name: 'Post', author_id: 'user-7',
                                             sub_assets: [{ name: 'caption.txt', content: { plain_text: 'Look' } },
                                                          { name: 'photo.png', url: 'https://example.com/photo.png' }],
                                             request_options: { idempotency_key: 'post-1' })
client.assets.decide(updated.id, decision: 'blocked', note: 'Spam')
client.assets.decide(updated.id, decision: 'purged', note: 'Illegal', confirm_purge: true)
by_external_id = client.assets.retrieve_by_external_id('post-1', request_options: { deadline_ms: 10_000 })
review_request = client.assets.request_review(by_external_id.id, note: 'Reported by a user',
                                                                 request_options: { idempotency_key: 'report-1' })
queued_review = [review_request.id, review_request.asset_id, review_request.reason, review_request.status, review_request.note,
                 review_request.created_at]
client.assets.request_review(by_external_id.id)
client.assets.wait_for_decision(uploaded.id, timeout: 30).classification.moderation.decision
client.assets.remove_content(updated.id).content.updated_at
signed = client.cdn.sign_asset_url(asset_id: updated.id, expires_in: 600, resource: 'rendered',
                                   transform: { width: 200, fit: 'cover' })
expires = signed.expires_at
info = client.cdn.get_asset_info(signed.url, viewer_claims: { region: 'DE' })
blurred = info.moderation_pending
available = info.availability == 'available' && info.content.rendered&.kind
tagged = uploaded.auto_tagging_status == 'done' && uploaded.alt_text
trashed = client.assets.delete(updated.id).asset&.trashed_at
restored = client.assets.restore(updated.id).trashed_at
trash = client.assets.list(trashed: true).map(&:trashed_at)
version = client.assets.classify(name: 'v2.txt', content: { data: 'v2', type: 'text/plain' }, external_id: 'post-1',
                                 overwrite: true)
versions = client.assets.list_versions(version.id, page_size: 10).auto_paging_each
                 .map { |item| [item.version_external_id, item.previous_asset_id, item.replaced_by_asset_id] }
rolled_back = client.assets.rollback(version.id).external_id

folder = client.folders.create(name: 'Inbox', parent_id: nil)
client.folders.update(folder.id, name: 'Archive')
client.folders.move(folder.id, parent_id: nil)
folders = client.folders.list(sort: '-createdAt', page_size: 20)
folders.items.map(&:parent_id)
folders.ancestors.map(&:name)
client.folders.list(parent_id: folder.id, sort: 'name').auto_paging_each.map(&:name)
client.folders.retrieve(folder.id)
client.folders.delete(folder.id)

authors = client.authors.list(status: 'watched', sort: '-strikes', page_size: 20)
authors.map(&:strikes)
client.authors.list.auto_paging_each.map(&:author_id)
client.authors.list.map(&:last_seen_at)
client.authors.list(email: 'priya@example.com').map(&:author_id)
search = client.assets.search(query: 'cat', uploader_id: 'upl_1')
search.map { |match| match.asset.uploader_id }
client.assets.search(query: 'cat', cursor: search.next_cursor) if search.has_more && search.next_cursor
record = client.authors.retrieve('user-42')
client.authors.update(record.author_id, status: 'suspended', status_until: 1_767_225_600_000, reason: 'Spam',
                                        revision: record.revision)
client.authors.update('user-42', status: 'active', reason: nil)
client.authors.list_signals('user-42', page_size: 10).map do |signal|
  [signal.kind, signal.outcome, signal.asset_id, signal.created_at]
end
client.authors.delete('user-42')

site = client.projects.update_settings(
  settings: {
    origins: ['https://dailybugle.example'],
    human_check: 'off',
    discussions: { premoderation: 'new-authors', sign_in: { sso: true, email: false },
                   avatar_uploads: false, attachments: true }
  }
)
site.settings.discussions.sign_in.email
[site.settings.discussions.avatar_uploads, site.settings.discussions.attachments, site.avatar_uploader_id,
 site.attachment_uploader_id]
client.projects.update_settings(settings: { discussions: { close_after_days: nil } }, revision: site.revision)
updated_site = client.projects.update_settings(settings: { human_check: 'always', native_apps: true })
[updated_site.settings.human_check, updated_site.settings.native_apps]
client.projects.retrieve_settings.settings.origins
imported = client.discussions.import(posts: [
                                       { id: 'c-1', thread: { key: 'article-1', url: 'https://dailybugle.example/1' },
                                         author: { id: 'u-7', name: 'Priya', email: nil }, body: 'Great piece.',
                                         created_at: 1_765_000_000_000,
                                         attachments: [{ url: 'https://dailybugle.example/pic.jpg' }] },
                                       { id: 'c-2', parent_id: 'c-1', thread: { key: 'article-1' },
                                         author: { id: 'u-8', name: 'Sam' }, body: 'Agreed.', created_at: 1_765_000_001_000,
                                         status: 'removed' }
                                     ], classify: false)
imported.failed.map(&:code)
thread = client.threads.list(status: 'open', key: 'article-1').items.first
client.threads.list(visibility: 'private', member_id: 'user-1').items.flat_map(&:members)
chat = client.threads.create(key: 'chat-1', visibility: 'private', members: %w[user-1 user-2], title: nil)
client.threads.update(chat.id, members: ['user-1'], revision: chat.revision).visibility
client.threads.update(thread.id, status: 'closed', premoderation: nil, title: 'Council votes', url: nil) if thread
post_item = client.posts.list(status: 'published').auto_paging_each.first
client.posts.update(post_item.id, featured: true).featured if post_item
client.posts.decide(post_item.id, decision: 'blocked', note: 'Not a customer', reason: 'fake').removal&.reason if post_item
client.posts.retrieve('post_1').author.name
client.posts.retrieve('post_1').attachments.map(&:url)
client.posts.list(author_id: 'athr_1').map(&:body)
reader = client.authors.retrieve('athr_1')
reader.profile&.then do |profile|
  [profile.name, profile.email, profile.reply_emails, profile.published_posts,
   profile.created_at]
end
exported = client.authors.export(reader.author_id)
[exported.author.profile&.name, exported.posts.map(&:thread_key),
 exported.posts.flat_map(&:attachments).map(&:preview_url), exported.likes.map(&:post_id)]
avatar = client.authors.delete_avatar(reader.author_id).profile&.avatar
[avatar.asset_id, avatar.source, avatar.status, avatar.url] if avatar
client.authors.update_profile(reader.author_id, reply_emails: false).profile&.reply_emails
client.authors.end_sessions(reader.author_id)
client.authors.delete(reader.author_id)
domain = client.domains.create(hostname: 'images.dailybugle.example', cloudinary_paths: true)
domain.dns_record.value
domain.verification_record.name
client.domains.update(domain.id, cloudinary_paths: false, shared_pages: true).status
client.domains.retrieve(domain.id).problems
client.domains.list(page_size: 10).auto_paging_each.map(&:hostname)
client.domains.delete(domain.id)
shared_page = client.shared_pages.create(
  sections: [{ folder_id: 'fldr_7Nc4Wq2Lm8Xt5Rk9Bv3P' }, { title: 'Winners', asset_ids: ['asset_9Tc7Yp3Wq2Lm8Xt5Rk4B'] }],
  collect: { folder_id: nil }, slug: 'sports-day', allowed_emails: ['@dailybugle.example'], allow_access_requests: true,
  password: 'relay-1932', expires_at: nil, max_downloads: 25, notify_creator: true, exclude_ai_safety_flagged: true
)
client.shared_pages.update(shared_page.id, title: nil, collect: nil, slug: nil, password: nil, allow_download: false,
                                           max_downloads: nil).url
[shared_page.collect&.file_count, shared_page.allowed_emails&.first, shared_page.sections.map(&:title)]
client.shared_pages.retrieve(shared_page.id).status
client.shared_pages.list(folder_id: shared_page.sections.first&.folder_id).auto_paging_each.map(&:url)
client.shared_pages.delete(shared_page.id)

hash_list = client.hash_lists.create(name: 'Removed images', action: 'block', description: nil)
client.hash_lists.update(hash_list.id, action: 'flag', description: nil)
hash_lists = client.hash_lists.list(page_size: 20)
hash_lists.map(&:action)
client.hash_lists.list(sort: 'createdAt').auto_paging_each.map(&:name)
client.hash_lists.retrieve(hash_list.id)
entry = client.hash_lists.add_entry(hash_list.id, hash: '0' * 64, quality: 90, label: 'Report 1042')
client.hash_lists.add_entry(hash_list.id, asset_id: 'asset-1')
entries = client.hash_lists.list_entries(hash_list.id, page_size: 50)
entries.each_page { |entries_page| entries_page.map { |item| item[:hash] } }
client.hash_lists.remove_entry(hash_list.id, entry.id)
client.hash_lists.delete(hash_list.id)

lenses = client.lenses.ensure(lenses: [{ identifier: 'thumb', name: 'Thumb', type: 'image', active: true,
                                         transform: { width: 128, format: 'webp' } }])
lens = client.lenses.ensure(lenses: [{ identifier: 'small', name: 'Small', type: 'image' }]).first
lens_width = lenses.first&.dig(:transform, 'width')
card = client.lenses.create(identifier: 'card', name: 'Card', type: 'image', active: true, description: nil,
                            transform: { width: 600 })
client.lenses.update(card.id, name: 'Wide card', transform: { width: 1200 })
client.lenses.retrieve(card.id).identifier
lens_page = client.lenses.list(page_size: 10, sort: '-createdAt')
lens_names = lens_page.map(&:name) if lens_page.next_page?
client.lenses.list.auto_paging_each.map(&:active)
client.lenses.delete(card.id)

policy = client.policies.retrieve_assigned
mode = policy.preset&.mode
policies = client.policies.list(page_size: 10, sort: 'createdAt')
policies.map(&:project_ids)
client.policies.list.auto_paging_each.map(&:name)
custom = client.policies.create(name: 'Strict', settings: policy.settings)
client.policies.update(custom.id, revision: custom.revision, name: 'Stricter')
kids = client.policies.create(preset_id: 'children-platform')
preset_version = kids.preset&.version || 1
client.policies.reset(kids.id, revision: kids.revision, preset_version: preset_version)
client.policies.upgrade(kids.id, revision: kids.revision, preset_version: preset_version)
client.policies.set_automatic_updates(policy.id, enabled: false, revision: policy.revision,
                                                 preset_version: policy.preset&.latest_version || 1)
client.policies.assign(policy_id: kids.id)
client.policies.delete(custom.id)
uploaders = client.uploaders.ensure(
  uploaders: [{ key: 'avatars', name: 'Avatars', revision: 0, allowed_content_types: ['image/*'], folder_id: nil }]
)
avatars = uploaders.uploaders.first
created_uploader = client.uploaders.create(key: 'docs', name: 'Docs', access: 'anyone', daily_upload_limit: 50)
client.uploaders.retrieve(created_uploader.id).by_type&.fetch('image', nil)&.max_size_in_bytes
client.uploaders.update(created_uploader.id, by_type: { 'video' => { max_size_in_bytes: 4 }, '.pdf' => {} })
client.uploaders.update(created_uploader.id, name: 'Documents', revision: created_uploader.revision)
client.uploaders.list(page_size: 10, sort: '-createdAt').map(&:key)
client.uploaders.list.auto_paging_each.map(&:revision)
client.uploaders.delete(avatars&.id || 'upl_1')
project_settings = client.projects.retrieve_settings
usage = client.projects.retrieve_usage(period: 'year')
[usage.project_id, usage.period.kind, usage.meters.first&.meter, usage.meters.first&.daily&.first]
client.projects.replace_settings(revision: project_settings.revision, settings: { block_unmoderated_assets: false, remote_url_rule: nil })
client.projects.replace_settings(settings: { ai_media_search_enabled: true }, search_indexing_budget_units: 120)
author_settings = client.projects.update_settings(
  settings: { author_rules: { enabled: true, status: 'suspended' }, author_signals: { velocity: { uploads: 50 } } }
).settings
[author_settings.author_signals.velocity.window_minutes, author_settings.author_signals.repetition.copies].sum
author_settings.author_rules.status.to_s
sampled_percent = project_settings.settings.human_review.allowed_sample_percent
fields = client.metadata_fields.ensure(fields: [{ id: 'userId', title: 'User', type: 'string', icon: 'user', color: '#2563eb' }])
created_field = client.metadata_fields.create(id: 'score', title: 'Score', type: 'number')
client.metadata_fields.retrieve(created_field.id)
client.metadata_fields.update('score', title: 'Score v2', revision: fields.revision)
client.metadata_fields.list.fields.map(&:id)
client.metadata_fields.delete('userId', revision: fields.revision)
client_token = client.client_tokens.sign(
  expires_in: 300,
  read: { folder_id: 'fldr_1', accept: 'image/*' },
  upload: { uploader_id: 'upl_1', external_id: 'post-42', policy_id: 'pol_1' },
  author: { id: 'user-42', name: 'Priya', avatar_url: 'https://example.com/42.png' }
)
client_token.expires_at
CalmLens::MockServerClient.sign_client_token('clsk_test', { project_id: 'proj_1', author: { id: 'u', name: 'P' } },
                                             now: 0, nonce: 'n').token
sub_asset_token = client.client_tokens.sign(upload: { uploader_id: 'upl_1', parent_id: bundle.id }).token

url = client.cdn.get_asset_url(asset_id: 'post-1', resource: 'preview', lens: lens.identifier, viewer_claims: { age_confirmed: true })
renditions = asset.content.hls&.renditions&.map { |rendition| [rendition.kind, rendition.bandwidth] }
embed = client.cdn.get_asset_url(external_id: 'post-1', project_id: 'project-2', resource: 'embed')
hls = client.cdn.sign_asset_url(external_id: 'post-1', resource: 'hls').url
bytes = client.cdn.serve(asset_id: 'post-1', init: { method: 'HEAD', headers: { 'If-None-Match' => 'x' } }) do |response|
  response.success? ? response.body(limit: 1024) : nil
end

feed = client.events.list
cursor = feed.next_cursor
feed.each_page.map(&:next_cursor)
client.events.list(cursor: cursor, types: %w[asset.blocked asset.purged], asset_id: 'asset-1').map { |item| item.actor.type }
batched = client.assets.batch(asset_ids: ['asset-1'], operation: 'delete').batch_id
client.assets.batch(asset_ids: ['asset-1'], operation: 'add-tags', tags: %w[a b])
client.assets.batch(asset_ids: ['asset-1'], operation: 'move', folder_id: nil)
client.assets.batch(asset_ids: ['asset-1'], operation: 'set-visibility', visibility: 'public')
client.assets.batch(asset_ids: ['asset-1'], operation: 'update-metadata', metadata: { 'userId' => nil })
client.events.list(cursor: cursor).auto_paging_each do |event|
  case event.type
  when 'asset.blocked', 'asset.purged'
    event.facts.select { |fact| fact.key == 'flagged-categories' }.map(&:value)
  end
  current = client.events.retrieve_asset(event)
  current.sequence >= (event.resource&.sequence || 0) if current
  [event.resource&.kind, event.resource&.id] if event.newer_than?(nil) && CalmLens.newer_event?(event, 3)
end
about_asset = { 'resource' => { 'kind' => 'asset', 'id' => 'asset-1', 'sequence' => 1 } }
retrieved = client.events.retrieve_asset(about_asset, request_options: { max_retries: 0 })
retrieved.classification.moderation.decision if retrieved
custom_call = client.request('GET', '/projects/project/assets', query: { pageSize: 1 }, request_options: { max_retries: 0 })

begin
  client.assets.retrieve('missing')
rescue CalmLens::NotFoundError => e
  [e.code == CalmLens::ErrorCodes::ASSET_NOT_FOUND, e.status, e.request_id, e.details&.dig('issues'), e.body, e.url]
rescue CalmLens::UnprocessableEntityError, CalmLens::PayloadTooLargeError => e
  e.http_method
end

webhook = CalmLens.parse_webhook_event(payload: '{}', signature: 'v1=x', timestamp: '1', secret: 'whsec')
webhook_status = webhook.dig(:asset, :classification, :moderation, :decision)
webhook_test = webhook.test?
webhook_actor = webhook.actor.type
flagged = CalmLens.get_event_fact(webhook, 'flagged-categories')
webhook_facts = CalmLens.get_event_facts(webhook).keys
client.close

# @type var moderate: ^(CalmLens::MockModerationInput) -> (CalmLens::MockDecision::status | CalmLens::MockDecision)
moderate = lambda do |input|
  next 'pending' if input.queued? && input.trigger == 'upload'

  text = input.content.text
  text&.include?('threat') ? CalmLens::MockDecision.of('blocked').flag('violence', 0.9, 'violence-threat' => 0.9) : 'allowed'
end
mock = CalmLens::MockServerClient.new(moderate: moderate)
completed = mock.complete_processing('asset-1', CalmLens::MockDecision.of('age-restricted').not_evaluated('profanity'))
mock.complete_processing('asset-2')
mock.complete_processing('asset-3', CalmLens::MockDecision.of('allowed').region('DE', 'blocked', 'de-unconstitutional-symbols', 'hate')
                                                         .region('GB', 'age-restricted', 'gb-adult-content'))
mock.fail_next_request('upload/rate-limit-reached', operation: 'assets.create', details: { 'reason' => 'busy' }, retry_after: 30)
mock.fail_next_request('transport-error', operation: 'assets.retrieve', times: 3)
mock.fail_requests('timeout', operation: 'assets.list').clear_failures
mock.serve_url('https://example.com/photo', content: 'bytes', type: 'image/png')
mock_key_id = CalmLens::MockServerClient::API_KEY_ID
mock.enqueue_event(type: 'asset.allowed', asset_id: 'asset-1',
                   actor: { type: 'automated', id: nil }, facts: [{ key: 'asset-name', value: 'beach.jpg' }])
mock.state.assets.each_value { |item| item['classification'] }
mock.enqueue(status: 503, body: { code: 'server/unavailable' }).requests.map(&:path)
answered = mock.clear_requests.requests.map(&:status)
fetched = mock.fetch_cdn(mock.cdn.sign_asset_url(asset_id: 'asset-1', resource: 'rendered').url).status

test_input_key = ENV.fetch('CALMLENS_TEST_INPUT_KEY')
mixed = CalmLens::TestInputs::PRESETS.fetch(:mixed)
signed_code = CalmLens::TestInputs.generate_text_code(mixed, test_input_key)
scored = CalmLens::TestInputs.generate_text_code({ instances: [{ category: 'violence', score: 0.9, qualifiers: ['violence-threat'] }] },
                                                 test_input_key)
phrase = CalmLens::TestInputs.generate_media_code('violence', test_input_key)
painted = CalmLens::TestInputs.paint_image('violence', test_input_key).png

[decision, request_id, processing, failure, history, removal, format, camera, score, ages, matched_decision, raw, names, more,
 children, matched, expires, available, blurred, lens_width, url, renditions, embed, hls, bytes, webhook_status, webhook_test, earlier,
 author, completed, answered, fetched, signed_code, scored, phrase, painted, automated, decided_by, reviewer_note, regional, batched,
 webhook_actor, segments, lens_names, mode, token, flagged, webhook_facts, sampled_percent, custom_call, from_env, queued_review,
 mock_key_id, tagged, trashed, restored, trash, versions, rolled_back, bundle_state, completed_bundle, created_bundle, sub_asset_token,
 open_until]
