import type { CatalogRecord } from '../src/catalog';
interface Statement { bind(...values: unknown[]): Statement; all<T>(): Promise<{results:T[]}> }
interface Database { prepare(sql: string): Statement }
interface Assets { fetch(request: Request): Promise<Response> }
interface Env { DB: Database; ASSETS: Assets }
export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(request);
    if (request.method !== 'GET') return Response.json({error:'Method not supported'}, {status:405});
    if (url.pathname === '/api/status') {
      const result = await env.DB.prepare('SELECT 1 AS ready').all<{ready:number}>();
      return Response.json({service:'Campus Waymark', database: result.results[0]?.ready === 1});
    }
    if (url.pathname === '/api/catalog') {
      const university = url.searchParams.get('university') || 'Obafemi Awolowo University';
      const area = url.searchParams.get('area') || '';
      const search = '%' + (url.searchParams.get('q') || '').trim() + '%';
      const limit = Math.min(100,Math.max(1,Math.floor(Number(url.searchParams.get('limit')) || 50)));
      const offset = Math.max(0,Math.floor(Number(url.searchParams.get('offset')) || 0));
      const result = await env.DB.prepare(
        "SELECT * FROM catalog WHERE university = ? AND status = 'Published' AND (? = '' OR area = ?) AND (title LIKE ? OR detail LIKE ? OR course LIKE ?) ORDER BY updated_at DESC, id ASC LIMIT ? OFFSET ?"
      ).bind(university,area,area,search,search,search,limit+1,offset).all<CatalogRecord>();
      return Response.json({items:result.results.slice(0,limit), nextOffset:result.results.length > limit ? offset+limit : null});
    }
    return Response.json({error:'Not found'}, {status:404});
  }
};
