import { DOMParser } from '@xmldom/xmldom';
import { SignedXml } from 'xml-crypto';
import { X509Certificate } from 'node:crypto';

const DS = 'http://www.w3.org/2000/09/xmldsig#';
const elements = (node) => Array.from(node.getElementsByTagName('*'));
const ds = (node, name) => Array.from(node.getElementsByTagNameNS(DS, name));
const canonical = new Set([
  'http://www.w3.org/TR/2001/REC-xml-c14n-20010315',
  'http://www.w3.org/TR/2001/REC-xml-c14n-20010315#WithComments',
  'http://www.w3.org/2001/10/xml-exc-c14n#',
  'http://www.w3.org/2001/10/xml-exc-c14n#WithComments',
]);
const digests = new Set([
  'http://www.w3.org/2000/09/xmldsig#sha1',
  'http://www.w3.org/2001/04/xmlenc#sha256',
  'http://www.w3.org/2001/04/xmlenc#sha512',
]);
const signatures = new Set([
  'http://www.w3.org/2000/09/xmldsig#rsa-sha1',
  'http://www.w3.org/2001/04/xmldsig-more#rsa-sha256',
  'http://www.w3.org/2001/04/xmldsig-more#rsa-sha512',
]);

// Optional display metadata comes exclusively from authenticated reference bytes.
function signedSigningTime(references) {
  try {
    const values = new Set();
    for (const reference of references) {
      const document = new DOMParser().parseFromString(reference, 'text/xml');
      for (const element of elements(document)) {
        const value = element.textContent.trim();
        if (
          element.localName === 'SigningTime' &&
          /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})?$/.test(value) &&
          Number.isFinite(Date.parse(value))
        )
          values.add(value);
      }
    }
    return values.size === 1 ? [...values][0] : undefined;
  } catch {
    return undefined;
  }
}

// No remote key, reference, trust-chain, OCSP or CRL retrieval is performed.
export function verifyXmlSignatures(xml) {
  const result = {
    status: 'unverified',
    integrity: 'unverified',
    certificateTrust: 'unverified',
    revocation: 'unverified',
    signatures: [],
  };
  try {
    if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw new Error('UNSAFE_XML');
    const doc = new DOMParser({
      onError: () => {
        throw new Error('MALFORMED_XML');
      },
    }).parseFromString(xml, 'text/xml');
    const all = elements(doc);
    const invoiceNodes = all.filter((n) => n.localName === 'DLHDon');
    // Extraction must consume the single, structurally placed invoice, never a nested decoy.
    if (
      invoiceNodes.length !== 1 ||
      !['HDon', 'TDiep'].includes(doc.documentElement.localName) ||
      invoiceNodes[0].parentNode.localName !== 'HDon'
    )
      throw new Error('AMBIGUOUS_INVOICE');
    const invoice = invoiceNodes[0];
    const ids = new Map();
    for (const node of all) {
      for (const attr of Array.from(node.attributes || [])) {
        if (attr.localName.toLowerCase() !== 'id') continue;
        if (!attr.value || ids.has(attr.value)) throw new Error('DUPLICATE_ID');
        ids.set(attr.value, node);
      }
    }
    const nodes = ds(doc, 'Signature');
    if (all.some((n) => n.localName === 'Signature' && n.namespaceURI !== DS))
      throw new Error('INVALID_SIGNATURE_NAMESPACE');
    if (!nodes.length) return { ...result, status: 'unsigned', integrity: 'unsigned' };
    if (nodes.length > 8) throw new Error('TOO_MANY_SIGNATURES');
    for (const node of nodes) {
      const entry = {
        role:
          node.parentNode.localName === 'NBan'
            ? 'seller'
            : node.parentNode.localName === 'CQT'
              ? 'tax_authority'
              : node.parentNode.localName === 'NMua'
                ? 'buyer'
                : 'other',
        status: 'unverified',
        coversInvoice: false,
        certificateTrust: 'unverified',
        revocation: 'unverified',
      };
      result.signatures.push(entry);
      try {
        let coversInvoice = false;
        const refs = ds(node, 'Reference');
        if (!refs.length || refs.length > 32) throw new Error('INVALID_REFERENCES');
        for (const ref of refs) {
          const uri = ref.getAttribute('URI');
          // Fragment values address literal, unique attributes, not schema-typed XML Names.
          // Viettel uses digit-leading UUIDs; continue to reject paths, XPointer and remote URIs.
          if (uri !== '' && !/^#[A-Za-z0-9_][\w.:-]*$/.test(uri))
            throw new Error('UNSAFE_REFERENCE');
          const target = uri === '' ? doc.documentElement : ids.get(uri.slice(1));
          if (!target) throw new Error('MISSING_REFERENCE');
          let current = invoice;
          while (current) {
            if (current === target) coversInvoice = true;
            current = current.parentNode;
          }
        }
        for (const algorithm of [
          ...ds(node, 'CanonicalizationMethod'),
          ...ds(node, 'Transform'),
          ...ds(node, 'DigestMethod'),
          ...ds(node, 'SignatureMethod'),
        ]) {
          const uri = algorithm.getAttribute('Algorithm');
          const allowed =
            algorithm.localName === 'DigestMethod'
              ? digests
              : algorithm.localName === 'SignatureMethod'
                ? signatures
                : canonical;
          if (
            !allowed.has(uri) &&
            !(algorithm.localName === 'Transform' && uri === `${DS}enveloped-signature`)
          ) {
            entry.status = 'unsupported';
            throw new Error('UNSUPPORTED_ALGORITHM');
          }
        }
        const certs = ds(node, 'X509Certificate');
        if (!certs.length) {
          entry.status = 'unverified';
          entry.reason = 'MISSING_CERTIFICATE';
          continue;
        }
        const encoded = certs[0].textContent.replace(/\s/g, '');
        if (!/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) throw new Error('INVALID_CERTIFICATE');
        const cert = new X509Certificate(Buffer.from(encoded, 'base64'));
        entry.subject = cert.subject;
        entry.issuer = cert.issuer;
        entry.certificateValidity =
          Date.now() >= Date.parse(cert.validFrom) && Date.now() <= Date.parse(cert.validTo)
            ? 'current'
            : 'expired_or_not_yet_valid';
        const verifier = new SignedXml({
          publicCert: cert.toString(),
          getCertFromKeyInfo: () => null,
        });
        verifier.loadSignature(node);
        if (!verifier.checkSignature(xml) || verifier.getSignedReferences().length !== refs.length)
          throw new Error('SIGNATURE_OR_DIGEST_INVALID');
        entry.coversInvoice = coversInvoice;
        entry.status = 'valid';
        const signingTime = signedSigningTime(verifier.getSignedReferences());
        if (signingTime) entry.signingTime = signingTime;
      } catch (error) {
        if (entry.status !== 'unsupported') entry.status = 'invalid';
        entry.reason =
          entry.reason ||
          (error.message === 'UNSUPPORTED_ALGORITHM'
            ? error.message
            : 'SIGNATURE_OR_REFERENCE_INVALID');
      }
    }
    const states = result.signatures.map((s) => s.status);
    result.status = states.includes('invalid')
      ? 'invalid'
      : states.includes('unsupported')
        ? 'unsupported'
        : states.includes('unverified')
          ? 'unverified'
          : result.signatures.some((s) => s.coversInvoice)
            ? 'valid'
            : 'invalid';
    result.integrity = result.status;
    if (states.every((s) => s === 'valid') && !result.signatures.some((s) => s.coversInvoice))
      result.reason = 'INVOICE_NOT_SIGNED';
    return result;
  } catch (error) {
    return { ...result, status: 'invalid', integrity: 'invalid', reason: error.message };
  }
}
