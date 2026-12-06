import type { Rule } from '../core/types.js';
import {
  fileField,
  formatLine,
  impactTokensFrom,
  iterateLines,
  snippetOf,
  subjectDetail,
} from './rule-utils.js';

interface SignedUrlPattern {
  label: string;
  re: RegExp;
}

const PATTERNS: SignedUrlPattern[] = [
  { label: 'AWS presigned URL parameter', re: /X-Amz-(?:Signature|Credential|Security-Token|Expires)\s*=/i },
  { label: 'Google signed URL parameter', re: /X-Goog-(?:Signature|Credential|Expires)\s*=/i },
  { label: 'signature query parameter', re: /[?&]Signature=[^&\s"'`<>]*/ },
  {
    label: 'signed/expiring URL query parameter',
    // An empty inline value is fine: code often builds `?token=` + the token variable.
    re: /[?&](?:sig|signature|token|expires|expiry|sas|se|sv|sp|spr|access_token|auth_key)=[^&\s"'`<>]*/i,
  },
];

const URL_HINT = /https?:\/\//i;

export const signedUrlRule: Rule = {
  id: 'cache/signed-url',
  title: 'Signed or expiring URL in the cacheable prefix',
  description:
    'Presigned object URLs and tokenised links carry a signature and an expiry timestamp in the query string. They are different on every request, so any prompt or tool schema that embeds one can never be cached.',
  category: 'cache',
  defaultSeverity: 'error',
  docs: 'rules#cache-signed-url',
  detect(ctx) {
    for (const subject of ctx.subjects) {
      const isCode = subject.kind === 'file';
      for (const line of iterateLines(subject.text)) {
        for (const { label, re } of PATTERNS) {
          const match = re.exec(line.text);
          if (!match) continue;
          // A bare `token=` config key is not a prompt-cache problem: require a full URL,
          // or a canonical AWS/Google signature parameter.
          if (!URL_HINT.test(line.text) && !/X-(?:Amz|Goog)-/i.test(match[0])) continue;
          ctx.report({
            subjectId: subject.id,
            ...fileField(subject),
            line: formatLine(subject, line.index),
            column: match.index + 1,
            message: `${label} found in the ${isCode ? 'source' : 'prefix'} — the signature/expiry changes on every request, so the cached prefix is never reused.`,
            snippet: snippetOf(line.text),
            impactTokens: isCode ? 0 : impactTokensFrom(ctx, subject, line.offset + match.index),
            suggestion:
              'Never put signed or expiring URLs in the cached prefix; resolve the object in a tool result or the user turn and keep the stable reference in the schema.',
            detail: subjectDetail(subject),
          });
          break;
        }
      }
    }
  },
};
