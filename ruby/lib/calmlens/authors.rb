# frozen_string_literal: true

module CalmLens
  # Authors are the project's record of each `author_id` its uploads name: when CalmLens first and
  # last saw them, their strikes (uploads whose current decision blocks or purges them) and a
  # status. Refuse new content from `suspended` and `banned` authors in your app; a `watched`
  # author's uploads are held for review. A reader of hosted Comments is an author too, with a
  # `profile`: their display name, picture and reply-email setting. Reach it through
  # {ServerClient#authors}.
  class Authors < Resource
    # The prefix of this resource's operations in Internal::OPTION_KEYS.
    OPERATIONS = 'authors'

    # Lists one page of the project's authors, most recently seen first unless `sort` says otherwise.
    # @option options [String] :cursor the previous page's `next_cursor`
    # @option options [Integer] :page_size 1 to 100, default 50
    # @option options [String] :status `active`, `watched`, `suspended` or `banned`: matches the
    #   stored status, so check each author's `status`
    # @option options [String] :sort `lastSeenAt`, `createdAt`, `strikes` and `id`, at most two,
    #   comma-separated, descending when prefixed with `-`; `-lastSeenAt` by default
    # @option options [String] :site_id only authors with uploads on this site or a profile there,
    #   each with its `site` counts; status and strikes stay project-wide
    # @option options [String] :external_id only the author your uploads name with this `author_id`
    #   and the readers your site's sign-in gave this user ID, on any site
    # @option options [String] :email only the readers with this email address in their profile;
    #   with `external_id`, readers must match both
    # @return [AuthorPage] {Page#auto_paging_each} fetches the rest.
    def list(**options)
      call(options, __method__) do |api, request|
        page(AuthorPage, request('GET', project('authors'), query: api, request_options: request), options) { list(**_1) }
      end
    end

    # @param author_id [String] the `author_id` your uploads name; any text
    # @return [Author]
    def retrieve(author_id, **options)
      call(with_ids(options, author_id: author_id), __method__) do |api, request|
        build(Author, request('GET', author_path(api), request_options: request))
      end
    end

    # Watches, suspends, bans or reinstates an author. Their later uploads follow the new status;
    # uploads already decided don't change. Records an `author.status-changed` event.
    # @param author_id [String]
    # @option options [String] :status `active`, `watched`, `suspended` or `banned`
    # @option options [Integer, nil] :status_until when the status ends, in milliseconds since the
    #   epoch: required for `suspended`, optional for `watched`
    # @option options [String, nil] :reason
    # @option options [Integer] :revision the `revision` you last read, to refuse the update if the
    #   author changed since
    # @return [Author]
    def update(author_id, **options)
      call(with_ids(options, author_id: author_id), __method__) do |api, request|
        build(Author, request('PATCH', author_path(api), body: without(api, 'authorId'), request_options: request))
      end
    end

    # Deletes the author's record and strikes. Their assets stay, and a later upload naming the
    # author starts a new record. A reader of hosted Comments is erased: their profile, picture and
    # likes go, and their comments read as deleted.
    # @param author_id [String]
    # @return [nil]
    def delete(author_id, **options)
      call(with_ids(options, author_id: author_id), __method__) do |api, request|
        request('DELETE', author_path(api), request_options: request)
        nil
      end
    end

    # Everything CalmLens holds about the author: their record and profile, and a reader's comments
    # and likes, such as for a data access request.
    # @param author_id [String]
    # @return [AuthorExport]
    def export(author_id, **options)
      call(with_ids(options, author_id: author_id), __method__) do |api, request|
        build(AuthorExport, request('GET', "#{author_path(api)}/export", request_options: request))
      end
    end

    # Removes a reader's profile picture, so readers see their initial. A picture from your sign-in
    # token comes back only when the token brings a new `avatar_url`.
    # @param author_id [String]
    # @return [Author]
    def delete_avatar(author_id, **options)
      call(with_ids(options, author_id: author_id), __method__) do |api, request|
        build(Author, request('DELETE', "#{author_path(api)}/avatar", request_options: request))
      end
    end

    # Turns a reader's reply emails on or off, such as from your site's own notification settings.
    # Turn them on only with the reader's consent. Only readers of hosted Comments have a profile;
    # another author is `author/not-found`.
    # @param author_id [String]
    # @option options [Boolean] :reply_emails whether the reader gets an email when someone replies
    #   to their comments
    # @return [Author]
    def update_profile(author_id, **options)
      call(with_ids(options, author_id: author_id), __method__) do |api, request|
        build(Author, request('PATCH', "#{author_path(api)}/profile", body: without(api, 'authorId'),
                                                                     request_options: request))
      end
    end

    # Signs a reader of hosted Comments out everywhere, such as when they sign out of your site or
    # their account is suspended: every comments session they hold ends at once, and they can sign
    # in again. An author who isn't a reader has no sessions, so nothing changes.
    # @param author_id [String]
    # @return [nil]
    def end_sessions(author_id, **options)
      call(with_ids(options, author_id: author_id), __method__) do |api, request|
        request('DELETE', "#{author_path(api)}/sessions", request_options: request)
        nil
      end
    end

    # Lists the bot and spam signals CalmLens recorded on the author, newest first: posting faster
    # than a person could, or the same content again and again, with what each did. Signals never
    # change an upload's decision.
    # @param author_id [String]
    # @return [AuthorSignalList] enumerable over its `items`
    def list_signals(author_id, **options)
      call(with_ids(options, author_id: author_id), __method__) do |api, request|
        build(AuthorSignalList, request('GET', "#{author_path(api)}/signals", request_options: request))
      end
    end

    private

    def author_path(api) = project("authors/#{Internal.segment(api['authorId'])}")
  end
end
