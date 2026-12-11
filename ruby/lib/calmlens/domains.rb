# frozen_string_literal: true

module CalmLens
  # Custom domains are hostnames of your own, such as `images.example.com`, that serve the project's
  # assets. Add the returned `verification_record` (TXT) and `dns_record` (CNAME) at your DNS
  # provider; a domain becomes `active` once both are found and its certificate is issued. Reach it through {ServerClient#domains}.
  class Domains < Resource
    # The prefix of this resource's operations in Internal::OPTION_KEYS.
    OPERATIONS = 'domains'

    # Lists one page of the project's custom domains, newest first.
    # @option options [String] :cursor the previous page's `next_cursor`
    # @option options [Integer] :page_size 1 to 100, default 50
    # @option options [String] :site_id only the domains of this site
    # @return [CustomDomainPage] {Page#auto_paging_each} fetches the rest.
    def list(**options)
      call(options, __method__) do |api, request|
        page(CustomDomainPage, request('GET', project('domains'), query: api, request_options: request), options) { list(**_1) }
      end
    end

    # Adds a domain of your own to serve the project's assets from.
    # @option options [String] :hostname a subdomain such as `images.example.com`
    # @option options [String, nil] :site_id the site whose assets it serves; nil for the whole project
    # @option options [Boolean] :cloudinary_paths whether it also serves Cloudinary-style paths
    # @return [CustomDomain]
    def create(**options)
      call(options, __method__) do |api, request|
        build(CustomDomain, request('POST', project('domains'), body: api, request_options: request))
      end
    end

    # Gets a custom domain with its current status.
    # @param domain_id [String]
    # @return [CustomDomain]
    def retrieve(domain_id, **options)
      call(with_ids(options, domain_id: domain_id), __method__) do |api, request|
        build(CustomDomain, request('GET', domain_path(api), request_options: request))
      end
    end

    # Changes a domain's site, or whether it serves Cloudinary-style paths; options left out stay.
    # @param domain_id [String]
    # @option options [String, nil] :site_id nil serves the whole project
    # @option options [Boolean] :cloudinary_paths
    # @return [CustomDomain]
    def update(domain_id, **options)
      call(with_ids(options, domain_id: domain_id), __method__) do |api, request|
        build(CustomDomain, request('PATCH', domain_path(api), body: without(api, 'domainId'), request_options: request))
      end
    end

    # Stops serving assets from a domain and removes its certificate. The assets stay.
    # @param domain_id [String]
    # @return [nil]
    def delete(domain_id, **options)
      call(with_ids(options, domain_id: domain_id), __method__) do |api, request|
        request('DELETE', domain_path(api), request_options: request)
        nil
      end
    end

    private

    def domain_path(api) = "/domains/#{Internal.segment(api['domainId'])}"
  end
end
