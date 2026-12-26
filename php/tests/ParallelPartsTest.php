<?php

declare(strict_types=1);

use CalmLens\CalmLensException;
use CalmLens\ErrorCodes;
use CalmLens\Internal\UploadForm;
use CalmLens\ServerClient;
use CalmLens\Testing\MockServerClient;
use GuzzleHttp\Client;
use GuzzleHttp\Promise\Create;
use GuzzleHttp\Promise\Promise;
use GuzzleHttp\Promise\PromiseInterface;
use GuzzleHttp\Psr7\Response;
use GuzzleHttp\Psr7\Utils;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;
use Psr\Http\Client\ClientInterface;
use Psr\Http\Message\RequestInterface;
use Psr\Http\Message\ResponseInterface;

/** Uploads with checksums, and whose parts are sent several at once. */
final class ParallelPartsTest extends TestCase
{
    private const MIB = 1024 * 1024;
    private const PART = 5 * self::MIB;

    /** @var array<int, string> The bytes the API has, by part number. */
    private array $parts = [];
    /** @var array<int, string> */
    private array $keys = [];
    /** @var list<int> */
    private array $sent = [];
    private array $first = [];
    private int $listed = 0;
    private int $inFlight = 0;
    private int $mostInFlight = 0;
    /** The part answered with an error instead of being stored. */
    private ?int $refuse = null;

    /** Distinct bytes, so a part sent from the wrong offset shows. */
    private static function fileOf(int $length): string
    {
        $pattern = implode('', array_map(chr(...), range(0, 250)));
        return substr(str_repeat($pattern, intdiv($length, 251) + 1), 0, $length);
    }

    private function asset(int $count): array
    {
        $done = count($this->parts) === $count;
        return ['id' => 'asset-1', 'upload' => ['status' => $done ? 'completed' : 'uploading', 'partsReceived' => $done ? null : count($this->parts),
            'expiresAt' => $done ? null : 1], 'classification' => ['status' => 'pending', 'moderation' => ['decision' => null]]];
    }

    /** Answers a request of an upload of `$count` parts as the API does: the part that makes the file whole completes it. */
    private function answer(RequestInterface $request, int $count): Response
    {
        $json = static fn (array $body, int $status = 200) => new Response($status, ['Content-Type' => 'application/json'], json_encode($body));
        if ($request->getMethod() === 'GET' && str_ends_with($request->getUri()->getPath(), '/parts')) {
            $this->listed++;
            return $json(['parts' => array_map(static fn (int $number, string $part) => ['partNumber' => $number, 'sha256' => hash('sha256', $part)],
                array_keys($this->parts), $this->parts)]);
        }
        if ($request->getMethod() === 'GET' || $request->getHeaderLine('Idempotency-Replay-Only') === 'true') {
            return $json($this->asset($count));
        }
        parse_str($request->getUri()->getQuery(), $query);
        $number = (int) $query['partNumber'];
        $body = (string) $request->getBody();
        if ($number === 1) {
            $body = UploadForm::parse($request->getHeaderLine('Content-Type'), $body)['file'];
            $this->first = $query;
        }
        self::assertSame(hash('sha256', $body), $query['sha256'], "part $number's checksum");
        if ($number === $this->refuse) {
            return $json(['code' => ErrorCodes::UPLOAD_CHECKSUM_MISMATCH, 'message' => ''], 400);
        }
        $this->sent[] = $number;
        $this->parts[$number] = $body;
        $this->keys[$number] = $request->getHeaderLine('Idempotency-Key');
        return $json($this->asset($count));
    }

    /** Guzzle, whose requests are answered once waited for, so those sent at once are in flight together. */
    private function guzzle(int $count): Client
    {
        return new Client(['handler' => function (RequestInterface $request) use ($count): PromiseInterface {
            $this->mostInFlight = max($this->mostInFlight, ++$this->inFlight);
            $promise = new Promise(function () use (&$promise, $request, $count): void {
                $this->inFlight--;
                $promise->resolve($this->answer($request, $count));
            });
            return $promise;
        }]);
    }

    /** A PSR-18 client, which sends one request at a time. */
    private function oneAtATime(int $count): ClientInterface
    {
        return new class (fn (RequestInterface $request) => $this->answer($request, $count)) implements ClientInterface {
            public function __construct(private Closure $answer) {}
            public function sendRequest(RequestInterface $request): ResponseInterface { return ($this->answer)($request); }
        };
    }

    private static function errorCode(callable $call): ?string
    {
        try {
            $call();
        } catch (CalmLensException $error) {
            return $error->errorCode;
        }
        return null;
    }

    private function stored(): string
    {
        ksort($this->parts);
        return hash('sha256', implode('', $this->parts));
    }

    /** @return iterable<string, array{bool, int}> */
    public static function clients(): iterable
    {
        yield 'Guzzle sends four parts at once' => [true, 4];
        yield 'another client sends one at a time' => [false, 0];
    }

    #[DataProvider('clients')]
    public function testLaterPartsAreSentWithTheirChecksums(bool $guzzle, int $together): void
    {
        $file = self::fileOf(27 * self::MIB);
        $client = new ServerClient('key', 'p', httpClient: $guzzle ? $this->guzzle(6) : $this->oneAtATime(6), partSizeBytes: self::PART);
        $asset = $client->assets->create(['name' => 'clip.mp4', 'content' => ['data' => Utils::streamFor($file), 'type' => 'video/mp4',
            'sha256' => hash('sha256', $file)]], ['idempotencyKey' => 'K']);
        self::assertSame('completed', $asset->upload->status);
        self::assertSame(hash('sha256', $file), $this->stored());
        ksort($this->keys);
        self::assertSame([1 => 'K', 2 => 'K:part-2', 3 => 'K:part-3', 4 => 'K:part-4', 5 => 'K:part-5', 6 => 'K:part-6'], $this->keys);
        self::assertSame(['true', hash('sha256', $file)], [$this->first['parallelParts'], $this->first['totalSha256']]);
        self::assertSame($together, $this->mostInFlight);
    }

    public function testAResumedUploadListsItsPartsAndSendsOnlyTheMissingOnes(): void
    {
        $file = self::fileOf(27 * self::MIB);
        $client = new ServerClient('key', 'p', httpClient: $this->guzzle(6), partSizeBytes: self::PART);
        $create = fn () => $client->assets->create(['name' => 'clip.mp4', 'content' => ['bytes' => $file, 'type' => 'video/mp4']], ['idempotencyKey' => 'K']);
        $this->refuse = 3;
        self::assertSame(ErrorCodes::UPLOAD_CHECKSUM_MISMATCH, self::errorCode($create));
        self::assertSame(0, $this->listed);
        $had = array_keys($this->parts);
        $this->refuse = null;
        $this->sent = [];
        self::assertSame('completed', $create()->upload->status);
        sort($this->sent);
        self::assertSame([array_values(array_diff(range(1, 6), $had)), 1], [$this->sent, $this->listed]);
        self::assertSame(hash('sha256', $file), $this->stored());
    }

    public function testChecksumsAndParallelPartsOnUploadsSentByHand(): void
    {
        $queries = [];
        $client = new ServerClient('key', 'p', httpClient: new Client(['handler' => function (RequestInterface $request) use (&$queries) {
            parse_str($request->getUri()->getQuery(), $queries[]);
            return Create::promiseFor(new Response(200, [], json_encode(['id' => 'a', 'upload' => ['status' => 'uploading', 'expiresAt' => 5],
                'classification' => ['status' => 'queued', 'moderation' => ['decision' => null]]])));
        }]));
        $asset = $client->assets->create(['name' => 'a', 'part' => ['bytes' => 'first', 'type' => 'image/png', 'sha256' => 'aa'],
            'totalSizeInBytes' => 7, 'totalSha256' => 'bb', 'parallelParts' => true]);
        self::assertSame(5, $asset->upload->expiresAt);
        self::assertSame(['aa', 'bb', 'true'], [$queries[0]['sha256'], $queries[0]['totalSha256'], $queries[0]['parallelParts']]);
        $client->assets->uploadPart(['assetId' => 'a', 'part' => ['bytes' => 'ab', 'partNumber' => 2, 'sha256' => 'cc']]);
        $client->assets->create(['name' => 'a', 'content' => ['bytes' => 'whole', 'type' => 'image/png', 'sha256' => 'dd']]);
        self::assertSame(['cc', 'dd'], [$queries[1]['sha256'], $queries[2]['sha256']]);
        foreach ([
            fn () => $client->assets->create(['name' => 'a', 'content' => ['bytes' => 'x', 'type' => 'image/png'], 'parallelParts' => true]),
            fn () => $client->assets->create(['name' => 'a', 'content' => ['bytes' => 'x', 'type' => 'image/png'], 'totalSha256' => 'aa']),
            fn () => $client->assets->create(['name' => 'a', 'content' => ['plainText' => 'x', 'sha256' => 'aa']]),
            fn () => $client->assets->uploadPart(['assetId' => 'a', 'part' => ['plainText' => 'x', 'partNumber' => 2, 'sha256' => 'aa']]),
        ] as $call) {
            self::assertSame('sdk/invalid-argument', self::errorCode($call));
        }
        self::assertCount(3, $queries);
    }

    private static function start(ServerClient $client, string $file, string $whole): string
    {
        $first = substr($file, 0, self::PART);
        $asset = $client->assets->create(['name' => 'clip.mp4', 'part' => ['bytes' => $first, 'type' => 'video/mp4', 'sha256' => hash('sha256', $first)],
            'totalSizeInBytes' => strlen($file), 'totalSha256' => $whole, 'parallelParts' => true]);
        self::assertGreaterThan($asset->createdAt, $asset->upload->expiresAt);
        return $asset->id;
    }

    public function testTheMockTakesPartsOfAParallelUploadInAnyOrder(): void
    {
        $client = (new MockServerClient())->client();
        $file = self::fileOf(11 * self::MIB);
        $id = self::start($client, $file, hash('sha256', $file));
        $send = fn (int $number, string $bytes, ?string $sha256 = null) => $client->assets->uploadPart(['assetId' => $id,
            'part' => ['bytes' => $bytes, 'partNumber' => $number, 'sha256' => $sha256 ?? hash('sha256', $bytes)]]);
        $last = substr($file, 2 * self::PART);
        self::assertSame(ErrorCodes::UPLOAD_CHECKSUM_MISMATCH, self::errorCode(fn () => $send(3, $last, hash('sha256', $file))));
        $third = $send(3, $last);
        self::assertSame(['uploading', 2], [$third->upload->status, $third->upload->partsReceived]);
        self::assertSame(ErrorCodes::UPLOAD_PART_CONFLICT, self::errorCode(fn () => $send(3, str_repeat('x', strlen($last)))));
        $done = $send(2, substr($file, self::PART, self::PART));
        self::assertSame(['completed', null, strlen($file)], [$done->upload->status, $done->upload->expiresAt, $done->content->sizeInBytes]);
    }

    public function testTheMockRemovesAFileThatIsNotTheOneDeclared(): void
    {
        $client = (new MockServerClient())->client();
        $file = self::fileOf(11 * self::MIB);
        $id = self::start($client, $file, hash('sha256', 'another file'));
        $client->assets->uploadPart(['assetId' => $id, 'part' => ['bytes' => substr($file, self::PART, self::PART), 'partNumber' => 2]]);
        self::assertSame(ErrorCodes::UPLOAD_CHECKSUM_MISMATCH, self::errorCode(fn () => $client->assets->uploadPart(['assetId' => $id,
            'part' => ['bytes' => substr($file, 2 * self::PART), 'partNumber' => 3]])));
        self::assertSame(ErrorCodes::ASSET_NOT_FOUND, self::errorCode(fn () => $client->assets->retrieve(['assetId' => $id])));
    }

    private static function sign(array $upload): string
    {
        return (new ServerClient('clsk_test_key', 'p'))->clientTokens->sign(['upload' => ['uploaderId' => 'uploader-1', 'singleUse' => false] + $upload])->token;
    }

    public function testAnUploadTokenFixesItsAsset(): void
    {
        $token = self::sign(['name' => 'photo.jpg', 'visibility' => 'private', 'processingOptions' => ['retainContent' => true], 'maxSizeInBytes' => 1024,
            'allowedContentTypes' => ['image/jpeg', 'image/png'], 'metadata' => ['orderId' => 7], 'tags' => ['source'], 'policyId' => 'pol_1']);
        $claims = json_decode(base64_decode(strtr(explode('.', substr($token, 5))[0], '-_', '+/')), true);
        self::assertSame(['u' => 'uploader-1', 'l' => 'photo.jpg', 'v' => 'private', 'o' => ['retainContent' => true], 's' => 1024,
            'c' => 'image/jpeg,image/png', 'm' => ['orderId' => 7], 'g' => ['source'], 'y' => 'pol_1'], $claims['u']);
    }

    public function testAnUploadTokenTheApiWouldRefuseIsNotSigned(): void
    {
        foreach ([['name' => ' '], ['name' => str_repeat('x', 1025)], ['visibility' => 'hidden'], ['processingOptions' => ['a']], ['maxSizeInBytes' => 0],
            ['allowedContentTypes' => []], ['allowedContentTypes' => ['not a type']], ['metadata' => ['a' => str_repeat('x', 8192)]], ['metadata' => ['a']],
            ['tags' => ['']], ['tags' => array_fill(0, 101, 'a')],
            ['policyId' => ' '], ['policyId' => str_repeat('p', 65)]] as $upload) {
            self::assertSame('sdk/invalid-argument', self::errorCode(fn () => self::sign($upload)), json_encode($upload));
        }
    }

    public function testTheMockModeratesAnUploadWithItsTokensPolicy(): void
    {
        $mock = new MockServerClient();
        $client = $mock->client();
        $client->projects->updateSettings(['settings' => ['nativeApps' => true]]);
        $policy = $client->policies->create(['presetId' => 'children-platform']);
        $uploader = $client->uploaders->ensure(['uploaders' => [['key' => 'photos', 'name' => 'Photos']]])['uploaders'][0];
        $upload = static fn (string $policyId) => $mock->receiveBrowserUpload($uploader['id'], ['name' => 'photo.png', 'data' => 'png', 'type' => 'image/png',
            'token' => $client->clientTokens->sign(['upload' => ['uploaderId' => $uploader['id'], 'policyId' => $policyId]])['token']]);
        self::assertSame($policy->id, $upload($policy->id)->policyId);
        self::assertSame(ErrorCodes::POLICY_NOT_FOUND, self::errorCode(static fn () => $upload('pol_' . str_repeat('0', 20))));
    }
}
