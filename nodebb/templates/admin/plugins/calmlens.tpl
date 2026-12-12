<div class="acp-page-container">
	<!-- IMPORT admin/partials/settings/header.tpl -->

	<div class="row m-0">
		<div id="spy-container" class="col-12 col-md-8 px-0 mb-4" tabindex="0">
			<form role="form" class="calmlens-settings">
				<div class="mb-4">
					<h5 class="fw-bold tracking-tight settings-header">Connection</h5>
					<p class="text-muted">Check new and edited posts and their images with your CalmLens project's moderation policy. Posts it blocks wait in the post queue.</p>
					<div class="mb-3">
						<label class="form-label" for="calmlens-api-key">API key</label>
						<input type="password" id="calmlens-api-key" name="apiKey" class="form-control" autocomplete="off">
						<p class="form-text">A CalmLens API key that can create, read and update assets.</p>
					</div>
					<div class="mb-3">
						<label class="form-label" for="calmlens-project-id">Project ID</label>
						<input type="text" id="calmlens-project-id" name="projectId" class="form-control">
					</div>
					<div class="mb-3">
						<label class="form-label" for="calmlens-site-id">Site ID</label>
						<input type="text" id="calmlens-site-id" name="siteId" class="form-control">
						<p class="form-text">Optional: the CalmLens site the forum's checks belong to.</p>
					</div>
					<div class="mb-3">
						<label class="form-label" for="calmlens-webhook-secret">Webhook signing secret</label>
						<input type="password" id="calmlens-webhook-secret" name="webhookSecret" class="form-control" autocomplete="off">
						<p class="form-text">The signing secret of the CalmLens webhook that sends decisions to <code>{config.relative_path}{webhookPath}</code> on your forum.</p>
					</div>
				</div>

				<div class="mb-4">
					<h5 class="fw-bold tracking-tight settings-header">Checks</h5>
					<div class="form-check form-switch mb-3">
						<input type="checkbox" class="form-check-input" id="calmlens-check-images" name="checkImages" checked>
						<label for="calmlens-check-images" class="form-check-label">Check images</label>
						<p class="form-text">Check images uploaded to posts as well as their text.</p>
					</div>
					<div class="form-check form-switch mb-3">
						<input type="checkbox" class="form-check-input" id="calmlens-hold-undecided" name="holdUndecided">
						<label for="calmlens-hold-undecided" class="form-check-label">Hold undecided posts</label>
						<p class="form-text">Queue posts CalmLens has not decided yet, or written while CalmLens could not be reached, until a decision or a moderator releases them.</p>
					</div>
					<div class="form-check form-switch">
						<input type="checkbox" class="form-check-input" id="calmlens-check-moderators" name="checkModerators">
						<label for="calmlens-check-moderators" class="form-check-label">Check moderators' posts</label>
						<p class="form-text">Check posts by administrators and global moderators too.</p>
					</div>
				</div>
			</form>
		</div>

		<!-- IMPORT admin/partials/settings/toc.tpl -->
	</div>
</div>
