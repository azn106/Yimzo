import { describe, expect, it } from 'vitest';
import {
  buildYimstaOpenApiDocument,
  buildYimzoOpenApiDocument,
} from '../../packages/contracts/src/openapi.js';

describe('Yimzo OpenAPI route inventory', () => {
  it('publishes the complete current controller route inventory', () => {
    const document = buildYimzoOpenApiDocument();
    const paths = Object.entries(document.paths);
    const operationCount = paths.reduce((total, [, pathItem]) => {
      const operations = Object.keys(pathItem as Record<string, unknown>)
        .filter((key) => ['get', 'post', 'put', 'patch', 'delete', 'head'].includes(key));
      return total + operations.length;
    }, 0);

    expect(paths).toHaveLength(103);
    expect(operationCount).toBe(130);
  });

  it('keeps all HTTP methods for shared resource paths', () => {
    const paths = buildYimzoOpenApiDocument().paths as Record<string, Record<string, unknown>>;

    expect(Object.keys(paths['/songs/{id}/lyrics'])).toEqual(
      expect.arrayContaining(['get', 'put', 'delete']),
    );
    expect(Object.keys(paths['/playlists/{id}'])).toEqual(
      expect.arrayContaining(['get', 'patch', 'delete']),
    );
    expect(Object.keys(paths['/settings'])).toEqual(
      expect.arrayContaining(['get', 'put']),
    );
    expect(Object.keys(paths['/youtube/cookies'])).toEqual(
      expect.arrayContaining(['get', 'post', 'delete']),
    );
  });

  it('retains the deprecated internal builder alias', () => {
    expect(buildYimstaOpenApiDocument()).toEqual(buildYimzoOpenApiDocument());
  });
});
