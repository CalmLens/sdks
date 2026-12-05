# frozen_string_literal: true

require 'json'

module CalmLens
  module Testing
    # Viewer claims as the CDN reads them (ViewerClaims.ts): a JSON object whose `region`, if any,
    # is a viewer country and whose `ageConfirmed`, if any, is a boolean. Anything else is
    # `viewer-claims/invalid`, as on the CDN.
    # @api private
    module MockViewerClaims
      # The ISO 3166-1 alpha-2 countries a viewer's `region` can be (Jurisdiction.ts). EU is not a
      # viewer country.
      VIEWER_COUNTRIES = %w[
        AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY
        BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK
        FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR
        IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK
        ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM
        PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF
        TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW
      ].freeze

      module_function

      # The claims in a `viewerClaims` query value (nil for none): `{}` without any.
      def parse(text)
        claims = text.nil? ? {} : JSON.parse(text)
        valid = claims.is_a?(Hash) && (!claims.key?('region') || VIEWER_COUNTRIES.include?(claims['region'])) &&
                (!claims.key?('ageConfirmed') || [true, false].include?(claims['ageConfirmed']))
        return claims if valid

        raise Failure.new(ErrorCodes::VIEWER_CLAIMS_INVALID, 'Invalid viewer claims', status: 400)
      rescue JSON::ParserError
        raise Failure.new(ErrorCodes::VIEWER_CLAIMS_INVALID, 'Invalid viewer claims', status: 400)
      end
    end
  end
end
