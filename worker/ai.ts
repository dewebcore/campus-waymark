import type { Env } from './shared.ts';

// Provider independent AI boundary. The application only ever talks to AiProvider.
export type AiRequest={system:string;prompt:string;maxOutputTokens:number;inline?:{mimeType:string;dataBase64:string}[];json?:boolean};
export type AiResult={text:string;inputTokens:number;outputTokens:number};
export type AiErrorKind='unavailable'|'rate_limited'|'blocked'|'failed';
export class AiError extends Error {
  kind:AiErrorKind;
  constructor(kind:AiErrorKind){super(kind);this.kind=kind}
}
export interface AiProvider {name:string;model:string;generate(request:AiRequest):Promise<AiResult>}

// Gemini Developer API. Endpoint, header and body follow Google's published REST reference.
export function geminiProvider(env:Env):AiProvider|null {
  // No default model: Google retires names regularly, so the operator chooses one on purpose.
  if(!env.GEMINI_API_KEY||!env.GEMINI_MODEL||!/^[\w.-]{1,64}$/.test(env.GEMINI_MODEL))return null;
  const model=env.GEMINI_MODEL,key=env.GEMINI_API_KEY;
  return {name:'gemini',model,async generate(request) {
    let response:Response;
    try {
      response=await fetch('https://generativelanguage.googleapis.com/v1beta/models/'+model+':generateContent',{method:'POST',headers:{'Content-Type':'application/json','x-goog-api-key':key},
        body:JSON.stringify({systemInstruction:{parts:[{text:request.system}]},contents:[{role:'user',parts:[...(request.inline||[]).map(i=>({inlineData:{mimeType:i.mimeType,data:i.dataBase64}})),{text:request.prompt}]}],generationConfig:{maxOutputTokens:request.maxOutputTokens,...(request.json?{responseMimeType:'application/json'}:{})}}),signal:AbortSignal.timeout(request.inline?.length?55000:25000)});
    } catch {throw new AiError('unavailable')}
    if(response.status===429)throw new AiError('rate_limited');
    if(!response.ok)throw new AiError('failed');
    const data=await response.json() as {candidates?:{content?:{parts?:{text?:string;thought?:boolean}[]};finishReason?:string}[];promptFeedback?:{blockReason?:string};usageMetadata?:{promptTokenCount?:number;candidatesTokenCount?:number;thoughtsTokenCount?:number}};
    if(data.promptFeedback?.blockReason)throw new AiError('blocked');
    const parts=data.candidates?.[0]?.content?.parts||[];
    const out=parts.filter(p=>!p.thought).map(p=>p.text||'').join('').trim();
    if(!out)throw new AiError('failed');
    return {text:out,inputTokens:data.usageMetadata?.promptTokenCount||0,outputTokens:(data.usageMetadata?.candidatesTokenCount||0)+(data.usageMetadata?.thoughtsTokenCount||0)};
  }};
}
export function aiProvider(env:Env):AiProvider|null {return geminiProvider(env)}
