# frozen_string_literal: true

module CalmLens
  module Testing
    # The API's upload size limits, by type, for the mock to refuse uploads over them as the API
    # does (`upload/too-large`, its limit in `details.limitBytes`).
    # @api private
    module MockUploadLimits
      MIB = 1024 * 1024
      # Images: 10 MiB in one request, 20 MiB in parts.
      MAX_DIRECT_IMAGE = 10 * MIB
      MAX_MULTIPART_IMAGE = 20 * MIB
      # Audio and video: 50 MiB in one request, 2 GiB in parts.
      MAX_MEDIA = 50 * MIB
      MAX_LONG_MEDIA = 2 * 1024 * MIB
      # However they are sent: PDFs up to 2,000 MiB, other documents up to 50 MiB, other files up
      # to 5,000 MiB.
      MAX_PDF = 2000 * MIB
      MAX_OTHER_DOCUMENT = 50 * MIB
      MAX_FILE = 5000 * MIB

      module_function

      # The most bytes an upload of MIME type `mime` may hold, in one request or `in_parts`.
      def limit(mime, in_parts:)
        mime = mime.to_s.split(';').first.to_s.strip.downcase
        if mime == 'application/pdf' then MAX_PDF
        elsif Internal::UPLOAD_MIME_DOCUMENTS.include?(mime) then MAX_OTHER_DOCUMENT
        elsif mime.start_with?('image/') then in_parts ? MAX_MULTIPART_IMAGE : MAX_DIRECT_IMAGE
        elsif mime.start_with?('audio/', 'video/') then in_parts ? MAX_LONG_MEDIA : MAX_MEDIA
        else MAX_FILE
        end
      end

      # `upload/too-large` when `size` bytes are over the limit, as the API answers it.
      def check(mime, size, in_parts:)
        allowed = limit(mime, in_parts: in_parts)
        return if size.nil? || size <= allowed

        raise Failure.new(ErrorCodes::UPLOAD_TOO_LARGE, "The upload can be at most #{allowed} bytes",
                          details: { 'limitBytes' => allowed, 'source' => 'plan' })
      end
    end
  end
end
