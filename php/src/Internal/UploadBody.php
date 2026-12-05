<?php

declare(strict_types=1);

namespace CalmLens\Internal;

use CalmLens\ErrorCodes;
use GuzzleHttp\Psr7\Utils;
use Psr\Http\Message\StreamInterface;

/** @internal */
final class UploadBody
{
    /**
     * The body of upload content. A declared `sizeInBytes` must match the bytes left: it becomes the
     * request's length. Part sizes are the API's to judge.
     */
    public static function from(mixed $content, bool $multipart): StreamInterface
    {
        if (!is_array($content)) {
            Values::invalid('Content must be an array', ErrorCodes::UPLOAD_PAYLOAD_INVALID);
        }
        $keys = array_values(array_intersect(['plainText', 'base64', 'data', 'bytes'], array_keys($content)));
        if (count($keys) !== 1) {
            Values::invalid('Supply exactly one payload representation', ErrorCodes::UPLOAD_PAYLOAD_INVALID);
        }
        $kind = $keys[0];
        $value = $content[$kind];
        if ($kind === 'plainText' && !is_string($value)) {
            Values::invalid('plainText must be a string', ErrorCodes::UPLOAD_PAYLOAD_INVALID);
        }
        if ($kind === 'base64') {
            if (!is_string($value)) {
                Values::invalid('base64 must be a string', ErrorCodes::UPLOAD_PAYLOAD_INVALID);
            }
            $raw = preg_replace('/\s/', '', preg_replace('/^data:[^,]*;base64,/', '', $value));
            if (($multipart && strlen($raw) % 4 !== 0) || ($value = base64_decode($raw, true)) === false) {
                Values::invalid('Invalid base64; encode each part separately', ErrorCodes::UPLOAD_PAYLOAD_INVALID);
            }
        }
        if (!is_string($value) && !is_resource($value) && !$value instanceof StreamInterface) {
            Values::invalid('Expected bytes or a readable stream', ErrorCodes::UPLOAD_PAYLOAD_INVALID);
        }
        $stream = is_resource($value) ? new BorrowedResourceStream($value) : Utils::streamFor($value);
        if (!$stream->isReadable()) {
            Values::invalid('Stream is not readable', ErrorCodes::UPLOAD_PAYLOAD_INVALID);
        }
        $known = $stream->getSize();
        if ($known !== null && $stream->isSeekable()) {
            $known -= $stream->tell();
        } elseif (!$stream->isSeekable()) {
            $known = null;
        }
        $size = $content['sizeInBytes'] ?? $known;
        // A file stream may leave its size out; multipart parts need exact byte counts.
        if (($size !== null || $multipart) && (!is_int($size) || $size < 0 || ($known !== null && $size !== $known))) {
            Values::invalid('sizeInBytes must match the remaining bytes; required for unsized multipart streams', ErrorCodes::UPLOAD_PAYLOAD_INVALID);
        }
        if (isset($content['isFinal']) && !is_bool($content['isFinal'])) {
            Values::invalid('isFinal must be a boolean', ErrorCodes::UPLOAD_PAYLOAD_INVALID);
        }
        return new UploadStream($stream, $size);
    }
}
