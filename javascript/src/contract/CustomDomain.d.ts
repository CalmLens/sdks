import { t as CursorPage } from "./Page-Bwn9Pb4k.js";
import "./RequestInfo-2DpGtKgM.js";
import * as zod from "zod";
/**
 * Custom domains: a hostname of the customer's own, such as `images.example.com`, that serves the
 * project's assets in place of the CalmLens CDN's. The customer proves the hostname is theirs with
 * a TXT record and points it at CalmLens with a CNAME record; CalmLens routes nothing to it until
 * the TXT record is found, then verifies the CNAME and issues its certificate. It serves the same paths as the CDN,
 * and optionally Cloudinary-style delivery paths, so links made for another media service keep
 * working once the domain points here.
 */
export declare const CUSTOM_DOMAINS_MAX_PER_PROJECT = 10;
/**
 * Where a domain is in its setup: waiting for its DNS records (the TXT record proving ownership,
 * then the CNAME), waiting for its certificate, serving, or failed (its verification or
 * certificate could not complete; `problems` says why).
 */
declare const CUSTOM_DOMAIN_STATUSES: readonly ["pending-dns", "pending-certificate", "active", "failed"];
type CustomDomainStatus = (typeof CUSTOM_DOMAIN_STATUSES)[number];
/** Whether `hostname` is one of CalmLens's own, which no customer can claim. */
export declare const isCalmLensHostname: (hostname: string) => boolean;
declare const CUSTOM_DOMAIN_SCHEMA: zod.ZodObject<{
  id: zod.ZodString;
  projectId: zod.ZodString;
  siteId: zod.ZodNullable<zod.ZodString>;
  hostname: zod.ZodString;
  status: zod.ZodEnum<{
    active: "active";
    failed: "failed";
    "pending-certificate": "pending-certificate";
    "pending-dns": "pending-dns";
  }>;
  dnsRecord: zod.ZodObject<{
    type: zod.ZodEnum<{
      CNAME: "CNAME";
      TXT: "TXT";
    }>;
    name: zod.ZodString;
    value: zod.ZodString;
  }, zod.core.$strip>;
  verificationRecord: zod.ZodObject<{
    type: zod.ZodEnum<{
      CNAME: "CNAME";
      TXT: "TXT";
    }>;
    name: zod.ZodString;
    value: zod.ZodString;
  }, zod.core.$strip>;
  problems: zod.ZodArray<zod.ZodString>;
  cloudinaryPaths: zod.ZodBoolean;
  checkedAt: zod.ZodNullable<zod.ZodNumber>;
  createdAt: zod.ZodNumber;
  updatedAt: zod.ZodOptional<zod.ZodNumber>;
}, zod.core.$strip>;
type CustomDomain = zod.infer<typeof CUSTOM_DOMAIN_SCHEMA>;
declare const CUSTOM_DOMAIN_CREATE_BODY_SCHEMA: zod.ZodObject<{
  hostname: zod.ZodString;
  siteId: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
  cloudinaryPaths: zod.ZodOptional<zod.ZodBoolean>;
}, zod.core.$strict>;
type CustomDomainCreateBody = zod.infer<typeof CUSTOM_DOMAIN_CREATE_BODY_SCHEMA>;
declare const CUSTOM_DOMAIN_UPDATE_BODY_SCHEMA: zod.ZodObject<{
  siteId: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
  cloudinaryPaths: zod.ZodOptional<zod.ZodBoolean>;
}, zod.core.$strict>;
type CustomDomainUpdateBody = zod.infer<typeof CUSTOM_DOMAIN_UPDATE_BODY_SCHEMA>;
type GetCustomDomainsResponse = CursorPage<CustomDomain>;
export type { CustomDomain, CustomDomainCreateBody, CustomDomainStatus, CustomDomainUpdateBody, GetCustomDomainsResponse };