import { readFileSync } from 'node:fs';
import { SignedXml } from 'xml-crypto';
const privateKey = readFileSync(new URL('./signatures/synthetic-key.pem', import.meta.url));
const publicCert = readFileSync(new URL('./signatures/synthetic-cert.pem', import.meta.url));
export const unsignedXml =
  '<HDon><DLHDon Id="invoice"><TTChung><KHHDon>C26TST</KHHDon><SHDon>1</SHDon><DVTTe>VND</DVTTe></TTChung><NDHDon><NBan><MST>0109990001</MST></NBan><TToan><TgTTTBSo>100000</TgTTTBSo></TToan></NDHDon></DLHDon><DSCKS><NBan></NBan><CQT></CQT></DSCKS></HDon>';
export function signXml(
  xml = unsignedXml,
  role = 'NBan',
  reference = "//*[local-name()='DLHDon']",
) {
  if (!xml.includes('<DSCKS>'))
    xml = xml.replace('</HDon>', '<DSCKS><NBan></NBan><CQT></CQT></DSCKS></HDon>');
  const signer = new SignedXml({
    privateKey:
      role === 'CQT'
        ? readFileSync(new URL('./signatures/synthetic-authority-key.pem', import.meta.url))
        : privateKey,
    publicCert:
      role === 'CQT'
        ? readFileSync(new URL('./signatures/synthetic-authority-cert.pem', import.meta.url))
        : publicCert,
    canonicalizationAlgorithm: 'http://www.w3.org/2001/10/xml-exc-c14n#',
    signatureAlgorithm: 'http://www.w3.org/2001/04/xmldsig-more#rsa-sha256',
  });
  for (const xpath of Array.isArray(reference) ? reference : [reference])
    signer.addReference({
      xpath,
      transforms: ['http://www.w3.org/2001/10/xml-exc-c14n#'],
      digestAlgorithm: 'http://www.w3.org/2001/04/xmlenc#sha256',
    });
  signer.computeSignature(xml, {
    location: {
      reference: `//*[local-name()='DSCKS']/*[local-name()='${role}']`,
      action: 'append',
    },
  });
  return signer.getSignedXml();
}
