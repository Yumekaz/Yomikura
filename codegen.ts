import type { CodegenConfig } from '@graphql-codegen/cli';

const config: CodegenConfig = {
  overwrite: true,
  schema: "schemas/suwayomi/2.4.2373.graphql",
  documents: "src/api/graphql/**/*.graphql",
  generates: {
    "src/api/graphql/generated/graphql.ts": {
      plugins: [
        {
          add: {
            content: "/* eslint-disable */"
          }
        },
        "typescript-operations",
        "typescript-graphql-request"
      ],
      config: {
        skipTypename: false,
        withHooks: false,
        withHOC: false,
        enumType: "native",
        withComponent: false,
        gqlImport: '../document#gql',
      }
    }
  }
};

export default config;
