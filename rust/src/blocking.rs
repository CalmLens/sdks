//! The blocking client (the `blocking` feature): the async client's API without `async`.
//!
//! It runs the async client on a private Tokio runtime with one worker thread, so it can be
//! created, cloned and dropped anywhere, including inside an async runtime. Its methods block
//! the calling thread, so do not call them from async code: use [`crate::ServerClient`] there, or
//! call them inside `tokio::task::spawn_blocking`.
//!
//! ```no_run
//! use calmlens::{blocking::ServerClient, models::*};
//!
//! fn main() -> calmlens::Result<()> {
//!     let client = ServerClient::new("your-api-key", "proj_8fK2mQx7Lp4NvB3tRz9Y")?;
//!     let asset = client.assets().classify(SubmitAsset::text("Hello world"))?;
//!     for asset in client.assets().iterate(ListAssets::default()) {
//!         println!("{}", asset?.id);
//!     }
//!     Ok(())
//! }
//! ```
use crate::error::{invalid_config, ErrorCode};
use crate::models::*;
use crate::{Error, ResourceEvent, Result};
use bytes::Bytes;
use futures_util::{Stream, StreamExt};
use http::{HeaderMap, StatusCode};
use std::{fmt, future::Future, pin::Pin, sync::Arc, time::Duration};

struct Runtime(Option<tokio::runtime::Runtime>);
impl Runtime {
    fn block_on<F: Future>(&self, future: F) -> F::Output {
        self.0
            .as_ref()
            .expect("runtime is present until drop")
            .block_on(future)
    }
}
impl Drop for Runtime {
    fn drop(&mut self) {
        // Never blocks, so dropping the client inside an async runtime cannot panic.
        if let Some(runtime) = self.0.take() {
            runtime.shutdown_background();
        }
    }
}

/// Configures a [`ServerClient`]; the options match [`crate::ServerClientBuilder`].
#[derive(Clone, Debug)]
pub struct ServerClientBuilder(crate::ServerClientBuilder);
impl ServerClientBuilder {
    /// A builder from the environment. See [`crate::ServerClientBuilder::from_env`].
    pub fn from_env() -> Result<Self> {
        crate::ServerClientBuilder::from_env().map(Self)
    }
    /// The API base URL.
    pub fn base_url(self, value: impl Into<String>) -> Self {
        Self(self.0.base_url(value))
    }
    /// The CDN base URL.
    pub fn cdn_base_url(self, value: impl Into<String>) -> Self {
        Self(self.0.cdn_base_url(value))
    }
    /// The timeout of each API call attempt. See [`crate::ServerClientBuilder::timeout`].
    pub fn timeout(self, value: Duration) -> Self {
        Self(self.0.timeout(value))
    }
    /// The timeout of each binary upload attempt. See
    /// [`crate::ServerClientBuilder::upload_timeout`].
    pub fn upload_timeout(self, value: Duration) -> Self {
        Self(self.0.upload_timeout(value))
    }
    /// The largest API response body the client reads. See
    /// [`crate::ServerClientBuilder::max_response_bytes`].
    pub fn max_response_bytes(self, value: usize) -> Self {
        Self(self.0.max_response_bytes(value))
    }
    /// The connect timeout.
    pub fn connect_timeout(self, value: Duration) -> Self {
        Self(self.0.connect_timeout(value))
    }
    /// The longest wait for the next response bytes.
    pub fn read_timeout(self, value: Duration) -> Self {
        Self(self.0.read_timeout(value))
    }
    /// How many times to retry a repeatable request.
    pub fn max_retries(self, value: u32) -> Self {
        Self(self.0.max_retries(value))
    }
    /// Sends every request through a proxy. See [`crate::ServerClientBuilder::proxy`].
    pub fn proxy(self, url: impl Into<String>) -> Self {
        Self(self.0.proxy(url))
    }
    /// Also trusts PEM root certificates. See
    /// [`crate::ServerClientBuilder::add_root_certificate`].
    pub fn add_root_certificate(self, pem: impl Into<Vec<u8>>) -> Self {
        Self(self.0.add_root_certificate(pem))
    }
    /// Names your application in the `User-Agent`. See [`crate::ServerClientBuilder::app_info`].
    pub fn app_info(
        self,
        name: impl Into<String>,
        version: Option<&str>,
        url: Option<&str>,
    ) -> Self {
        Self(self.0.app_info(name, version, url))
    }
    /// Validates the options and creates the client.
    pub fn build(self) -> Result<ServerClient> {
        ServerClient::from_async(self.0.build()?)
    }
}

/// The blocking CalmLens client. Clones are cheap and share connections and the runtime.
#[derive(Clone)]
pub struct ServerClient {
    client: crate::ServerClient,
    runtime: Arc<Runtime>,
}
impl fmt::Debug for ServerClient {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_tuple("blocking::ServerClient")
            .field(&self.client)
            .finish()
    }
}

impl ServerClient {
    /// A client for the production API with default options.
    pub fn new(api_key: impl Into<String>, project_id: impl Into<String>) -> Result<Self> {
        Self::builder(api_key, project_id).build()
    }
    /// A client from the environment. See [`crate::ServerClientBuilder::from_env`].
    pub fn from_env() -> Result<Self> {
        ServerClientBuilder::from_env()?.build()
    }
    /// A builder for a client with custom URLs, timeouts, retries, proxy or certificates.
    pub fn builder(
        api_key: impl Into<String>,
        project_id: impl Into<String>,
    ) -> ServerClientBuilder {
        ServerClientBuilder(crate::ServerClient::builder(api_key, project_id))
    }
    /// Wraps an async client, sharing its connections and lens cache.
    pub fn from_async(client: crate::ServerClient) -> Result<Self> {
        let runtime = tokio::runtime::Builder::new_multi_thread()
            .worker_threads(1)
            .thread_name("calmlens-blocking")
            .enable_all()
            .build()
            .map_err(|cause| {
                invalid_config(format!("Could not start the client runtime: {cause}"))
                    .with_source(cause)
            })?;
        Ok(Self {
            client,
            runtime: Arc::new(Runtime(Some(runtime))),
        })
    }
    /// The async client this wraps.
    pub fn as_async(&self) -> &crate::ServerClient {
        &self.client
    }
    /// A handle whose calls, including uploads and CDN downloads, time out after `timeout`.
    pub fn with_timeout(&self, timeout: Duration) -> Self {
        Self {
            client: self.client.with_timeout(timeout),
            runtime: self.runtime.clone(),
        }
    }
    /// A handle that retries repeatable requests up to `max_retries` times.
    pub fn with_max_retries(&self, max_retries: u32) -> Self {
        Self {
            client: self.client.with_max_retries(max_retries),
            runtime: self.runtime.clone(),
        }
    }
    fn wait<T>(&self, future: impl Future<Output = T>) -> T {
        self.runtime.block_on(future)
    }
    fn iter<T>(&self, stream: impl Stream<Item = T> + Send + 'static) -> Iter<T> {
        Iter {
            stream: Box::pin(stream),
            runtime: self.runtime.clone(),
        }
    }
    /// Asset operations.
    pub fn assets(&self) -> AssetsClient<'_> {
        AssetsClient(self)
    }
    /// Folder operations.
    pub fn folders(&self) -> FoldersClient<'_> {
        FoldersClient(self)
    }
    /// Author operations: the project's record of each `author_id` its uploads name.
    pub fn authors(&self) -> AuthorsClient<'_> {
        AuthorsClient(self)
    }
    /// Project settings operations. See [`crate::ProjectsClient`].
    pub fn projects(&self) -> ProjectsClient<'_> {
        ProjectsClient(self)
    }
    /// Discussion import operations. See [`crate::DiscussionsClient`].
    pub fn discussions(&self) -> DiscussionsClient<'_> {
        DiscussionsClient(self)
    }
    /// Custom domain operations. See [`crate::DomainsClient`].
    pub fn domains(&self) -> DomainsClient<'_> {
        DomainsClient(self)
    }
    /// Shared page operations. See [`crate::SharedPagesClient`].
    pub fn shared_pages(&self) -> SharedPagesClient<'_> {
        SharedPagesClient(self)
    }
    /// Author thread operations. See [`crate::ThreadsClient`].
    pub fn threads(&self) -> ThreadsClient<'_> {
        ThreadsClient(self)
    }
    /// Discussion post operations. See [`crate::PostsClient`].
    pub fn posts(&self) -> PostsClient<'_> {
        PostsClient(self)
    }
    /// Hash list operations.
    pub fn hash_lists(&self) -> HashListsClient<'_> {
        HashListsClient(self)
    }
    /// Moderation policy operations.
    pub fn policies(&self) -> PoliciesClient<'_> {
        PoliciesClient(self)
    }
    /// The project's uploaders: the rules for uploads from browsers and apps.
    pub fn uploaders(&self) -> UploadersClient<'_> {
        UploadersClient(self)
    }
    /// The project's metadata fields.
    pub fn metadata_fields(&self) -> MetadataFieldsClient<'_> {
        MetadataFieldsClient(self)
    }
    /// Lens operations: the project's named CDN transforms.
    pub fn lenses(&self) -> LensesClient<'_> {
        LensesClient(self)
    }
    /// The project's events feed.
    pub fn events(&self) -> EventsClient<'_> {
        EventsClient(self)
    }
    /// CDN URLs and downloads.
    pub fn cdn(&self) -> CdnClient<'_> {
        CdnClient(self)
    }
    /// Text moderation.
    pub fn text(&self) -> TextClient<'_> {
        TextClient(self)
    }
    /// Scoped client tokens (`clct_…`) for browsers and apps, signed locally.
    pub fn client_tokens(&self) -> ClientTokensClient<'_> {
        ClientTokensClient(self)
    }
}

/// An iterator that fetches pages as it is read.
pub struct Iter<T> {
    stream: Pin<Box<dyn Stream<Item = T> + Send>>,
    runtime: Arc<Runtime>,
}
impl<T> fmt::Debug for Iter<T> {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("Iter").finish_non_exhaustive()
    }
}
impl<T> Iterator for Iter<T> {
    type Item = T;
    fn next(&mut self) -> Option<T> {
        self.runtime.block_on(self.stream.next())
    }
}

macro_rules! blocking_methods {
    ($handle:ident => $async_handle:ident { $( $(#[$doc:meta])* fn $name:ident($($arg:ident: $ty:ty),*) -> $ret:ty; )* }) => {
        impl $handle<'_> {
            $(
                $(#[$doc])*
                pub fn $name(&self, $($arg: $ty),*) -> $ret {
                    self.0.wait(self.0.client.$async_handle().$name($($arg),*))
                }
            )*
        }
    };
}

/// Asset operations. See [`crate::AssetsClient`].
#[derive(Debug, Clone, Copy)]
pub struct AssetsClient<'a>(&'a ServerClient);
blocking_methods!(AssetsClient => assets {
    /// See [`crate::AssetsClient::create`].
    fn create(options: SubmitAsset) -> Result<Asset>;
    /// See [`crate::AssetsClient::classify`].
    fn classify(options: SubmitAsset) -> Result<Asset>;
    /// See [`crate::AssetsClient::upload_part`].
    fn upload_part(options: UploadPart) -> Result<Asset>;
    /// See [`crate::AssetsClient::search`].
    fn search(options: SearchAssets) -> Result<AssetSearchResponse>;
    /// See [`crate::AssetsClient::list`].
    fn list(options: ListAssets) -> Result<AssetPage>;
    /// See [`crate::AssetsClient::list_children`].
    fn list_children(options: ListChildren) -> Result<AssetPage>;
    /// See [`crate::AssetsClient::list_versions`].
    fn list_versions(options: ListVersions) -> Result<AssetPage>;
    /// See [`crate::AssetsClient::find_similar`].
    fn find_similar(options: FindSimilar) -> Result<SimilarAssets>;
    /// See [`crate::AssetsClient::list_timeline`].
    fn list_timeline(options: ListTimeline) -> Result<AssetTimelinePage>;
    /// See [`crate::AssetsClient::retrieve`].
    fn retrieve(options: RetrieveAsset) -> Result<Asset>;
    /// See [`crate::AssetsClient::retrieve_by_external_id`].
    fn retrieve_by_external_id(options: RetrieveByExternalId) -> Result<Asset>;
    /// See [`crate::AssetsClient::wait_for_decision`]. Blocks until the asset is decided or
    /// the timeout passes.
    fn wait_for_decision(options: WaitForDecision) -> Result<Asset>;
    /// See [`crate::AssetsClient::wait_for_delivery`].
    fn wait_for_delivery(options: WaitForDecision, resource: DeliveryResource) -> Result<Asset>;
    /// See [`crate::AssetsClient::create_version`].
    fn create_version(options: SubmitAsset) -> Result<Asset>;
    /// See [`crate::AssetsClient::update`].
    fn update(options: UpdateAsset) -> Result<Asset>;
    /// See [`crate::AssetsClient::classify_features`].
    fn classify_features(options: ClassifyFeatures) -> Result<Asset>;
    /// See [`crate::AssetsClient::retry`].
    fn retry(options: AssetId) -> Result<Asset>;
    /// See [`crate::AssetsClient::complete_bundle`].
    fn complete_bundle(options: AssetId) -> Result<Asset>;
    /// See [`crate::AssetsClient::create_bundle`]. Blocks until every step has run.
    fn create_bundle(options: CreateBundle) -> Result<Asset>;
    /// See [`crate::AssetsClient::decide`].
    fn decide(options: DecideAsset) -> Result<Asset>;
    /// See [`crate::AssetsClient::request_review`].
    fn request_review(options: RequestAssetReview) -> Result<AssetReviewRequest>;
    /// See [`crate::AssetsClient::remove_content`].
    fn remove_content(options: AssetId) -> Result<Asset>;
    /// See [`crate::AssetsClient::delete`].
    fn delete(options: DeleteAsset) -> Result<DeleteAssetResult>;
    /// See [`crate::AssetsClient::restore`].
    fn restore(options: AssetId) -> Result<Asset>;
    /// See [`crate::AssetsClient::rollback`].
    fn rollback(options: AssetId) -> Result<Asset>;
    /// See [`crate::AssetsClient::batch`].
    fn batch(options: BatchAssets) -> Result<BatchAssetsResponse>;
    /// See [`crate::AssetsClient::move_asset`].
    fn move_asset(options: MoveAsset) -> Result<Asset>;
});
impl AssetsClient<'_> {
    /// Every asset from `options.cursor` on, fetching pages as the iterator is read.
    pub fn iterate(&self, options: ListAssets) -> Iter<Result<Asset>> {
        self.0.iter(self.0.client.assets().iterate(options))
    }
    /// Every child of an asset from `options.cursor` on.
    pub fn iterate_children(&self, options: ListChildren) -> Iter<Result<Asset>> {
        self.0
            .iter(self.0.client.assets().iterate_children(options))
    }
    /// Every version of an asset from `options.cursor` on, newest first.
    pub fn iterate_versions(&self, options: ListVersions) -> Iter<Result<Asset>> {
        self.0
            .iter(self.0.client.assets().iterate_versions(options))
    }
    /// Every segment of an asset's findings timeline from `options.cursor` on.
    pub fn iterate_timeline(
        &self,
        options: ListTimeline,
    ) -> Iter<Result<MediaClassificationSegment>> {
        self.0
            .iter(self.0.client.assets().iterate_timeline(options))
    }
}

/// Folder operations. See [`crate::FoldersClient`].
#[derive(Debug, Clone, Copy)]
pub struct FoldersClient<'a>(&'a ServerClient);
blocking_methods!(FoldersClient => folders {
    /// See [`crate::FoldersClient::list`].
    fn list(options: ListFolders) -> Result<FolderPage>;
    /// See [`crate::FoldersClient::create`].
    fn create(options: CreateFolder) -> Result<Folder>;
    /// See [`crate::FoldersClient::retrieve`].
    fn retrieve(options: FolderId) -> Result<Folder>;
    /// See [`crate::FoldersClient::update`].
    fn update(options: UpdateFolder) -> Result<Folder>;
    /// See [`crate::FoldersClient::move_folder`].
    fn move_folder(options: MoveFolder) -> Result<Folder>;
    /// See [`crate::FoldersClient::delete`].
    fn delete(options: FolderId) -> Result<()>;
});
impl FoldersClient<'_> {
    /// Every child folder from `options.cursor` on, fetching pages as the iterator is read.
    pub fn iterate(&self, options: ListFolders) -> Iter<Result<Folder>> {
        self.0.iter(self.0.client.folders().iterate(options))
    }
}

/// Author operations. See [`crate::AuthorsClient`].
#[derive(Debug, Clone, Copy)]
pub struct AuthorsClient<'a>(&'a ServerClient);
blocking_methods!(AuthorsClient => authors {
    /// See [`crate::AuthorsClient::list`].
    fn list(options: ListAuthors) -> Result<AuthorPage>;
    /// See [`crate::AuthorsClient::retrieve`].
    fn retrieve(options: AuthorId) -> Result<Author>;
    /// See [`crate::AuthorsClient::update`].
    fn update(options: UpdateAuthor) -> Result<Author>;
    /// See [`crate::AuthorsClient::list_signals`].
    fn list_signals(options: ListAuthorSignals) -> Result<AuthorSignalList>;
    /// See [`crate::AuthorsClient::delete`].
    fn delete(options: AuthorId) -> Result<()>;
    /// See [`crate::AuthorsClient::export`].
    fn export(options: AuthorId) -> Result<AuthorExport>;
    /// See [`crate::AuthorsClient::delete_avatar`].
    fn delete_avatar(options: AuthorId) -> Result<Author>;
    /// See [`crate::AuthorsClient::update_profile`].
    fn update_profile(options: UpdateAuthorProfile) -> Result<Author>;
    /// See [`crate::AuthorsClient::end_sessions`].
    fn end_sessions(options: AuthorId) -> Result<()>;
});

/// Project settings operations. See [`crate::ProjectsClient`].
#[derive(Debug, Clone, Copy)]
pub struct ProjectsClient<'a>(&'a ServerClient);
blocking_methods!(ProjectsClient => projects {
    /// See [`crate::ProjectsClient::retrieve_settings`].
    fn retrieve_settings() -> Result<ProjectSettingsResource>;
    /// See [`crate::ProjectsClient::retrieve_usage`].
    fn retrieve_usage(options: RetrieveProjectUsage) -> Result<ProjectUsage>;
    /// See [`crate::ProjectsClient::replace_settings`].
    fn replace_settings(options: ReplaceProjectSettings) -> Result<ProjectSettingsResource>;
    /// See [`crate::ProjectsClient::update_settings`].
    fn update_settings(options: UpdateProjectSettings) -> Result<ProjectSettingsResource>;
});

/// Discussion import operations. See [`crate::DiscussionsClient`].
#[derive(Debug, Clone, Copy)]
pub struct DiscussionsClient<'a>(&'a ServerClient);
blocking_methods!(DiscussionsClient => discussions {
    /// See [`crate::DiscussionsClient::import`].
    fn import(options: ImportDiscussions) -> Result<DiscussionImportResult>;
});

/// Custom domain operations. See [`crate::DomainsClient`].
#[derive(Debug, Clone, Copy)]
pub struct DomainsClient<'a>(&'a ServerClient);
blocking_methods!(DomainsClient => domains {
    /// See [`crate::DomainsClient::list`].
    fn list(options: ListCustomDomains) -> Result<CustomDomainPage>;
    /// See [`crate::DomainsClient::create`].
    fn create(options: CreateCustomDomain) -> Result<CustomDomain>;
    /// See [`crate::DomainsClient::retrieve`].
    fn retrieve(options: CustomDomainId) -> Result<CustomDomain>;
    /// See [`crate::DomainsClient::update`].
    fn update(options: UpdateCustomDomain) -> Result<CustomDomain>;
    /// See [`crate::DomainsClient::delete`].
    fn delete(options: CustomDomainId) -> Result<()>;
});
impl DomainsClient<'_> {
    /// Every custom domain of the project from `options.cursor` on, fetching pages as the
    /// iterator is read.
    pub fn iterate(&self, options: ListCustomDomains) -> Iter<Result<CustomDomain>> {
        self.0.iter(self.0.client.domains().iterate(options))
    }
}

/// Shared page operations. See [`crate::SharedPagesClient`].
#[derive(Debug, Clone, Copy)]
pub struct SharedPagesClient<'a>(&'a ServerClient);
blocking_methods!(SharedPagesClient => shared_pages {
    /// See [`crate::SharedPagesClient::list`].
    fn list(options: ListSharedPages) -> Result<SharedPagePage>;
    /// See [`crate::SharedPagesClient::create`].
    fn create(options: CreateSharedPage) -> Result<SharedPage>;
    /// See [`crate::SharedPagesClient::retrieve`].
    fn retrieve(options: SharedPageId) -> Result<SharedPage>;
    /// See [`crate::SharedPagesClient::update`].
    fn update(options: UpdateSharedPage) -> Result<SharedPage>;
    /// See [`crate::SharedPagesClient::delete`].
    fn delete(options: SharedPageId) -> Result<()>;
});
impl SharedPagesClient<'_> {
    /// Every shared page of the project from `options.cursor` on, fetching pages as the iterator
    /// is read.
    pub fn iterate(&self, options: ListSharedPages) -> Iter<Result<SharedPage>> {
        self.0.iter(self.0.client.shared_pages().iterate(options))
    }
}

/// Discussion thread operations. See [`crate::ThreadsClient`].
#[derive(Debug, Clone, Copy)]
pub struct ThreadsClient<'a>(&'a ServerClient);
blocking_methods!(ThreadsClient => threads {
    /// See [`crate::ThreadsClient::list`].
    fn list(options: ListThreads) -> Result<DiscussionThreadPage>;
    /// See [`crate::ThreadsClient::create`].
    fn create(options: CreateThread) -> Result<DiscussionThread>;
    /// See [`crate::ThreadsClient::retrieve`].
    fn retrieve(options: ThreadId) -> Result<DiscussionThread>;
    /// See [`crate::ThreadsClient::update`].
    fn update(options: UpdateThread) -> Result<DiscussionThread>;
    /// See [`crate::ThreadsClient::delete`].
    fn delete(options: ThreadId) -> Result<()>;
});
impl ThreadsClient<'_> {
    /// Every thread of a project from `options.cursor` on, fetching pages as the iterator is read.
    pub fn iterate(&self, options: ListThreads) -> Iter<Result<DiscussionThread>> {
        self.0.iter(self.0.client.threads().iterate(options))
    }
}

/// Discussion post operations. See [`crate::PostsClient`].
#[derive(Debug, Clone, Copy)]
pub struct PostsClient<'a>(&'a ServerClient);
blocking_methods!(PostsClient => posts {
    /// See [`crate::PostsClient::list`].
    fn list(options: ListPosts) -> Result<DiscussionPostPage>;
    /// See [`crate::PostsClient::retrieve`].
    fn retrieve(options: PostId) -> Result<DiscussionPost>;
    /// See [`crate::PostsClient::update`].
    fn update(options: UpdatePost) -> Result<DiscussionPost>;
    /// See [`crate::PostsClient::decide`].
    fn decide(options: DecidePost) -> Result<DiscussionPost>;
});
impl PostsClient<'_> {
    /// Every post of a project from `options.cursor` on, fetching pages as the iterator is read.
    pub fn iterate(&self, options: ListPosts) -> Iter<Result<DiscussionPost>> {
        self.0.iter(self.0.client.posts().iterate(options))
    }
}

/// Hash list operations. See [`crate::HashListsClient`].
#[derive(Debug, Clone, Copy)]
pub struct HashListsClient<'a>(&'a ServerClient);
blocking_methods!(HashListsClient => hash_lists {
    /// See [`crate::HashListsClient::list`].
    fn list(options: ListHashLists) -> Result<HashListPage>;
    /// See [`crate::HashListsClient::retrieve`].
    fn retrieve(options: HashListId) -> Result<HashList>;
    /// See [`crate::HashListsClient::create`].
    fn create(options: CreateHashList) -> Result<HashList>;
    /// See [`crate::HashListsClient::update`].
    fn update(options: UpdateHashList) -> Result<HashList>;
    /// See [`crate::HashListsClient::delete`].
    fn delete(options: HashListId) -> Result<()>;
    /// See [`crate::HashListsClient::list_entries`].
    fn list_entries(options: ListHashListEntries) -> Result<HashListEntryPage>;
    /// See [`crate::HashListsClient::add_entry`].
    fn add_entry(options: AddHashListEntry) -> Result<HashListEntry>;
    /// See [`crate::HashListsClient::remove_entry`].
    fn remove_entry(options: HashListEntryId) -> Result<()>;
});
impl HashListsClient<'_> {
    /// Every hash list from `options.cursor` on, fetching pages as the iterator is read.
    pub fn iterate(&self, options: ListHashLists) -> Iter<Result<HashList>> {
        self.0.iter(self.0.client.hash_lists().iterate(options))
    }
    /// Every entry of a hash list from `options.cursor` on.
    pub fn iterate_entries(&self, options: ListHashListEntries) -> Iter<Result<HashListEntry>> {
        self.0
            .iter(self.0.client.hash_lists().iterate_entries(options))
    }
}

/// Moderation policy operations. See [`crate::PoliciesClient`].
#[derive(Debug, Clone, Copy)]
pub struct PoliciesClient<'a>(&'a ServerClient);
blocking_methods!(PoliciesClient => policies {
    /// See [`crate::PoliciesClient::list`].
    fn list(options: ListPolicies) -> Result<PolicyPage>;
    /// See [`crate::PoliciesClient::retrieve`].
    fn retrieve(options: PolicyId) -> Result<Policy>;
    /// See [`crate::PoliciesClient::create`].
    fn create(options: CreatePolicy) -> Result<Policy>;
    /// See [`crate::PoliciesClient::update`].
    fn update(options: UpdatePolicy) -> Result<Policy>;
    /// See [`crate::PoliciesClient::reset`].
    fn reset(options: ResetPolicy) -> Result<Policy>;
    /// See [`crate::PoliciesClient::upgrade`].
    fn upgrade(options: UpgradePolicy) -> Result<Policy>;
    /// See [`crate::PoliciesClient::set_automatic_updates`].
    fn set_automatic_updates(options: SetPolicyAutomaticUpdates) -> Result<Policy>;
    /// See [`crate::PoliciesClient::delete`].
    fn delete(options: PolicyId) -> Result<()>;
    /// See [`crate::PoliciesClient::retrieve_assigned`].
    fn retrieve_assigned() -> Result<Policy>;
    /// See [`crate::PoliciesClient::assign`].
    fn assign(options: AssignPolicy) -> Result<Policy>;
});
impl PoliciesClient<'_> {
    /// Every policy of the organisation from `options.cursor` on.
    pub fn iterate(&self, options: ListPolicies) -> Iter<Result<Policy>> {
        self.0.iter(self.0.client.policies().iterate(options))
    }
}

/// Uploader operations. See [`crate::UploadersClient`].
#[derive(Debug, Clone, Copy)]
pub struct UploadersClient<'a>(&'a ServerClient);
blocking_methods!(UploadersClient => uploaders {
    /// See [`crate::UploadersClient::list`].
    fn list(options: ListUploaders) -> Result<UploaderPage>;
    /// See [`crate::UploadersClient::retrieve`].
    fn retrieve(options: UploaderId) -> Result<Uploader>;
    /// See [`crate::UploadersClient::create`].
    fn create(options: CreateUploader) -> Result<Uploader>;
    /// See [`crate::UploadersClient::update`].
    fn update(options: UpdateUploader) -> Result<Uploader>;
    /// See [`crate::UploadersClient::ensure`].
    fn ensure(options: EnsureUploaders) -> Result<EnsureUploadersResponse>;
    /// See [`crate::UploadersClient::delete`].
    fn delete(options: UploaderId) -> Result<()>;
});
impl UploadersClient<'_> {
    /// Every uploader of the project from `options.cursor` on.
    pub fn iterate(&self, options: ListUploaders) -> Iter<Result<Uploader>> {
        self.0.iter(self.0.client.uploaders().iterate(options))
    }
}

/// Metadata field operations. See [`crate::MetadataFieldsClient`].
#[derive(Debug, Clone, Copy)]
pub struct MetadataFieldsClient<'a>(&'a ServerClient);
blocking_methods!(MetadataFieldsClient => metadata_fields {
    /// See [`crate::MetadataFieldsClient::list`].
    fn list() -> Result<MetadataFieldsResource>;
    /// See [`crate::MetadataFieldsClient::retrieve`].
    fn retrieve(options: MetadataFieldId) -> Result<MetadataField>;
    /// See [`crate::MetadataFieldsClient::create`].
    fn create(options: CreateMetadataField) -> Result<MetadataField>;
    /// See [`crate::MetadataFieldsClient::update`].
    fn update(options: UpdateMetadataField) -> Result<MetadataField>;
    /// See [`crate::MetadataFieldsClient::ensure`].
    fn ensure(options: EnsureMetadataFields) -> Result<MetadataFieldsResource>;
    /// See [`crate::MetadataFieldsClient::delete`].
    fn delete(options: DeleteMetadataField) -> Result<()>;
});

/// Lens operations. See [`crate::LensesClient`].
#[derive(Debug, Clone, Copy)]
pub struct LensesClient<'a>(&'a ServerClient);
blocking_methods!(LensesClient => lenses {
    /// See [`crate::LensesClient::ensure`].
    fn ensure(options: EnsureLenses) -> Result<Vec<Lens>>;
    /// See [`crate::LensesClient::list`].
    fn list(options: ListLenses) -> Result<LensPage>;
    /// See [`crate::LensesClient::create`].
    fn create(options: LensDefinition) -> Result<Lens>;
    /// See [`crate::LensesClient::retrieve`].
    fn retrieve(options: LensId) -> Result<Lens>;
    /// See [`crate::LensesClient::update`].
    fn update(options: UpdateLens) -> Result<Lens>;
    /// See [`crate::LensesClient::delete`].
    fn delete(options: LensId) -> Result<()>;
});
impl LensesClient<'_> {
    /// Every lens of the project from `options.cursor` on.
    pub fn iterate(&self, options: ListLenses) -> Iter<Result<Lens>> {
        self.0.iter(self.0.client.lenses().iterate(options))
    }
}

/// The events feed. See [`crate::EventsClient`].
#[derive(Debug, Clone, Copy)]
pub struct EventsClient<'a>(&'a ServerClient);
blocking_methods!(EventsClient => events {
    /// See [`crate::EventsClient::list`].
    fn list(options: ListEvents) -> Result<EventsPage>;
});
impl EventsClient<'_> {
    /// See [`crate::EventsClient::iterate`].
    pub fn iterate(&self, options: ListEvents) -> Iter<Result<Event>> {
        self.0.iter(self.0.client.events().iterate(options))
    }
    /// See [`crate::EventsClient::pages`].
    pub fn pages(&self, options: ListEvents) -> Iter<Result<EventsPage>> {
        self.0.iter(self.0.client.events().pages(options))
    }
    /// See [`crate::EventsClient::retrieve_asset`].
    pub fn retrieve_asset(&self, event: &impl ResourceEvent) -> Result<Option<Asset>> {
        self.0.wait(self.0.client.events().retrieve_asset(event))
    }
}

/// Text moderation. See [`crate::TextClient`].
#[derive(Debug, Clone, Copy)]
pub struct TextClient<'a>(&'a ServerClient);
blocking_methods!(TextClient => text {
    /// See [`crate::TextClient::classify`].
    fn classify(options: ClassifyText) -> Result<Asset>;
});

/// Signs client tokens. See [`crate::ClientTokensClient`].
#[derive(Debug, Clone, Copy)]
pub struct ClientTokensClient<'a>(&'a ServerClient);
impl ClientTokensClient<'_> {
    /// See [`crate::ClientTokensClient::sign`].
    pub fn sign(&self, options: SignClientToken) -> Result<SignedClientToken> {
        self.0.client.client_tokens().sign(options)
    }
}

/// CDN URLs, signed asset URLs, display info and downloads. See [`crate::CdnClient`].
#[derive(Debug, Clone, Copy)]
pub struct CdnClient<'a>(&'a ServerClient);
impl CdnClient<'_> {
    /// See [`crate::CdnClient::get_asset_url`].
    pub fn get_asset_url(&self, options: &CdnRequest) -> Result<String> {
        self.0.client.cdn().get_asset_url(options)
    }
    /// See [`crate::CdnClient::sign_transform_url`].
    pub fn sign_transform_url(&self, options: &CdnRequest) -> Result<String> {
        self.0.client.cdn().sign_transform_url(options)
    }
    /// See [`crate::CdnClient::sign_asset_url`].
    pub fn sign_asset_url(&self, options: SignAssetUrlOptions) -> Result<SignedAssetUrl> {
        self.0.client.cdn().sign_asset_url(options)
    }
    /// See [`crate::CdnClient::get_asset_info`].
    pub fn get_asset_info(&self, url: &str, options: GetAssetInfoOptions) -> Result<AssetInfo> {
        self.0
            .wait(self.0.client.cdn().get_asset_info(url, options))
    }
    /// Fetches an asset through the CDN; the response implements [`std::io::Read`].
    pub fn serve(&self, options: CdnRequest) -> Result<CdnResponse> {
        let response = self.0.wait(self.0.client.cdn().serve(options))?;
        Ok(CdnResponse {
            response,
            runtime: self.0.runtime.clone(),
            pending: Bytes::new(),
        })
    }
}

/// A streaming CDN response that implements [`std::io::Read`]. Drop it to close an
/// unfinished download.
pub struct CdnResponse {
    response: crate::CdnResponse,
    runtime: Arc<Runtime>,
    pending: Bytes,
}
impl fmt::Debug for CdnResponse {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        self.response.fmt(f)
    }
}
impl CdnResponse {
    /// The HTTP status.
    pub fn status(&self) -> StatusCode {
        self.response.status()
    }
    /// The response headers.
    pub fn headers(&self) -> &HeaderMap {
        self.response.headers()
    }
    /// Reads served image dimensions from the headers without consuming the body.
    pub fn get_asset_info(&self) -> Option<crate::ServedAssetInfo> {
        self.response.get_asset_info()
    }
    /// The next chunk of the body, or `None` at the end.
    pub fn chunk(&mut self) -> Result<Option<Bytes>> {
        if !self.pending.is_empty() {
            return Ok(Some(std::mem::take(&mut self.pending)));
        }
        self.runtime.block_on(self.response.chunk())
    }
    /// The whole body in memory.
    pub fn bytes(mut self) -> Result<Bytes> {
        let mut body = Vec::new();
        while let Some(chunk) = self.chunk()? {
            body.extend_from_slice(&chunk);
        }
        Ok(body.into())
    }
    /// The whole body as UTF-8 text.
    pub fn text(self) -> Result<String> {
        String::from_utf8(self.bytes()?.to_vec()).map_err(|cause| {
            Error::new(ErrorCode::InvalidResponse, "Invalid UTF-8 response").with_source(cause)
        })
    }
}
impl std::io::Read for CdnResponse {
    fn read(&mut self, buffer: &mut [u8]) -> std::io::Result<usize> {
        if self.pending.is_empty() {
            match self.runtime.block_on(self.response.chunk()) {
                Ok(Some(chunk)) => self.pending = chunk,
                Ok(None) => return Ok(0),
                Err(error) => {
                    let kind = if error.is_timeout() {
                        std::io::ErrorKind::TimedOut
                    } else {
                        std::io::ErrorKind::Other
                    };
                    return Err(std::io::Error::new(kind, error));
                }
            }
        }
        let count = buffer.len().min(self.pending.len());
        buffer[..count].copy_from_slice(&self.pending.split_to(count));
        Ok(count)
    }
}
