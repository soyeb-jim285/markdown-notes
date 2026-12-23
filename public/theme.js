{
  const theme = localStorage.getItem('theme') ?? 'system'
  if (theme === 'dark' || (theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches)) document.documentElement.classList.add('dark')
}
