# frozen_string_literal: true

require_relative 'top_level_domains'

module CalmLens
  module Testing
    # The links in a text asset, read as the API's link detection reads them (its
    # `textLinkDetection(collectLinks([], text))`): web links, `www.` hosts and bare hosts on a real
    # or test top-level domain, never email addresses, with `https://` added where the scheme was
    # left out, links OCR or a line break split joined first, and each link listed once.
    # testdata/text-links.json checks this reading against the API's own.
    # @api private
    module TextLinks
      module_function

      # `(?a)`: ASCII word characters and boundaries, as the API's JavaScript patterns have them, and
      # JavaScript's whitespace (`\s`).
      S = "\t\n\v\f\r \u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff"
      EMAIL = '[\w.%+-]+@[\w-]+(?:\.[\w-]+)+'
      LINK = %{\\b(?:https?://|www\\.)[^#{S}<>"'`]+|} +
             %{\\b((?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\\.)+(xn--[a-z0-9-]{1,59}|[a-z]{2,63}))\\b(/[^#{S}<>"'`]*)?}
      # An email first, so neither its local part nor its domain is read as a bare host. Without an
      # `@` no email can match, and skipping that alternative keeps a long run of letters from
      # taking time quadratic in its length.
      LINK_OR_EMAIL = Regexp.new("(?a)(#{EMAIL})|#{LINK}", Regexp::IGNORECASE)
      LINK_ONLY = Regexp.new("(?a)()#{LINK}", Regexp::IGNORECASE)
      TRAILING_PUNCTUATION = /[.,;:!?)\]}'"]+\z/
      # Reserved for documentation and testing (RFC 2606, RFC 6761).
      RESERVED_TEST_DOMAINS = %w[example test].freeze
      # Top-level domains that are also file extensions: a link only with a path or a subdomain.
      FILE_EXTENSION_DOMAINS = %w[md mov py rs sh zip].freeze
      # A link a line ends partway through, and the next line, unless that starts a link of its own.
      WRAPPED_LINK_LINE = %r{(?a)\b((?:https?://|www\.)[^#{S}<>"'`]*)[ \t]*\n[ \t]*(?!(?:https?:|www\.))([a-z0-9][^#{S}<>"'`]*)}i
      UNFINISHED_LINK_END = %r{[-/_?=&#%~+]\z}
      # The most links a text asset lists.
      MAX_TEXT_ASSET_LINKS = 1000

      # The links the API's link detection lists for a text asset with this text.
      # @param text [String]
      # @return [Array<String>]
      def links(text)
        repaired = repair_split_links(text)
        seen = {}
        found = []
        repaired.scan(repaired.include?('@') ? LINK_OR_EMAIL : LINK_ONLY) do
          match = Regexp.last_match
          next if match[1] && !match[1].empty?
          next if match[2] && match[3] && !bare_host_link?(match[2], match[3], match[4])

          link = match[0].sub(TRAILING_PUNCTUATION, '')
          url = link.match?(%r{\Ahttps?://}i) ? link : "https://#{link}"
          next if seen[url.downcase]

          seen[url.downcase] = true
          found << url
        end
        found.first(MAX_TEXT_ASSET_LINKS)
      end

      def known_domain?(domain) = MOCK_TOP_LEVEL_DOMAINS.include?(domain) || RESERVED_TEST_DOMAINS.include?(domain)

      # Whether a bare host (no scheme or `www.`) is a link.
      def bare_host_link?(host, tld, path)
        domain = tld.downcase
        # `Hello.World` is a sentence missing its space, not a host.
        return false if tld != domain && tld != tld.upcase
        return false unless known_domain?(domain)

        !FILE_EXTENSION_DOMAINS.include?(domain) || !path.nil? || host.split('.').length > 2
      end

      # Whether `link` stops partway: it ends on a joining character or its host lacks a domain.
      def unfinished_link?(link)
        return true if link.match?(UNFINISHED_LINK_END)

        rest = link.sub(%r{\Ahttps?://}i, '').sub(TRAILING_PUNCTUATION, '')
        return false if rest.match?(%r{[/?#]})

        labels = rest.sub(/\Awww\./i, '').split('.', -1)
        labels.length < 2 || !known_domain?(labels.last.downcase)
      end

      # `text` with the links OCR split around punctuation or a line ends partway through joined.
      def repair_split_links(text)
        repaired = text.gsub(%r{(?a)\b(https?):[#{S}]*//[#{S}]*}i, '\1://')
                       .gsub(%r{(?a)\b((?:https?://|www\.)[a-z0-9-]+)\.[#{S}]+([a-z0-9-]+)}i, '\1.\2')
                       .gsub(%r{(?a)\b((?:https?://|www\.)[^#{S}<>"'`]*[a-z0-9-])[#{S}]+\.([a-z0-9-]+)}i, '\1.\2')
        loop do
          previous = repaired
          repaired = repaired.gsub(WRAPPED_LINK_LINE) do
            match = Regexp.last_match
            unfinished_link?(match[1]) ? match[1] + match[2] : match[0]
          end
          return repaired if repaired == previous
        end
      end
    end
  end
end
