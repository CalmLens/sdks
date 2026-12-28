import "./esm-EXxDXn3p.js";
import { t as PUBLIC_ERROR_CODES } from "./PublicErrorCodes-MEQ1IXZ5.js";
import "./ZodUtils-CvOgVkQa.js";
import "./LazySchema-DaupBqqA.js";
import "./index.browser-CuPFTM1E.js";
import "./Ids-BYMLe2_A.js";
import "./Messages-CAx0COI8.js";
import { n as DOMAIN, o as SHARE_PAGE_DOMAIN, t as CONTENT_DOMAIN } from "./SharedConstants-hUYQnA2G.js";
import "./Page-DnNq-9Zq.js";
import "zod";
// packages/shared/src/CustomDomain.ts
/**
* Custom domains: a hostname of the customer's own, such as `images.example.com`, that serves the
* project's assets in place of the CalmLens CDN's. The customer proves the hostname is theirs with
* a TXT record and points it at CalmLens with a CNAME record; CalmLens routes nothing to it until
* the TXT record is found, then verifies the CNAME and issues its certificate. It serves the same paths as the CDN,
* and optionally Cloudinary-style delivery paths, so links made for another media service keep
* working once the domain points here. A domain can serve the project's shared pages instead
* (SharedPage.ts): never both, as a page's visitors and scripts have its origin to themselves.
*/
const CUSTOM_DOMAINS_MAX_PER_PROJECT = 10;
new RegExp(`^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\\.){2,}[a-z]{2,63}$`);
/** Whether `hostname` is one of CalmLens's own, which no customer can claim. */
const isCalmLensHostname = (hostname) => [
	DOMAIN,
	CONTENT_DOMAIN,
	SHARE_PAGE_DOMAIN
].some((domain) => hostname === domain || hostname.endsWith(`.${domain}`));
PUBLIC_ERROR_CODES.CURSOR_INVALID, PUBLIC_ERROR_CODES.PROJECT_NOT_FOUND;
PUBLIC_ERROR_CODES.PROJECT_NOT_FOUND, PUBLIC_ERROR_CODES.CUSTOM_DOMAIN_HOSTNAME_TAKEN, PUBLIC_ERROR_CODES.CUSTOM_DOMAIN_LIMIT_REACHED, PUBLIC_ERROR_CODES.CUSTOM_DOMAIN_UNAVAILABLE;
PUBLIC_ERROR_CODES.CUSTOM_DOMAIN_NOT_FOUND;
PUBLIC_ERROR_CODES.CUSTOM_DOMAIN_NOT_FOUND;
PUBLIC_ERROR_CODES.CUSTOM_DOMAIN_NOT_FOUND, PUBLIC_ERROR_CODES.CUSTOM_DOMAIN_UNAVAILABLE;
export { CUSTOM_DOMAINS_MAX_PER_PROJECT, isCalmLensHostname };
