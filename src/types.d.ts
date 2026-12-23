declare module 'markdown-it-*' {
  const plugin: import('markdown-it').PluginWithOptions<any>
  export default plugin
  export { plugin as full }
}
