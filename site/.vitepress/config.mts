import { defineConfig } from 'vitepress';

function bi(vi: string, en: string): string {
  return `<span class="nav-bi"><span class="nav-vi">${vi}</span><span class="nav-en">${en}</span></span>`;
}

export default defineConfig({
  lang: 'vi-VN',
  title: 'Oxford Dictionary of Public Health',
  description: 'Từ điển Y tế Công cộng Oxford song ngữ Anh–Việt: tra cứu 5.190 thuật ngữ offline',
  cleanUrls: true,
  lastUpdated: false,
  srcExclude: ['NAVIGATION_RULE.md'],

  head: [
    ['meta', { name: 'theme-color', content: '#2563eb' }],
    ['link', { rel: 'stylesheet', href: '/vendor/katex/katex.min.css' }],
    [
      'script',
      {},
      `(function(){try{var m=localStorage.getItem('bilingual-book-mode');if(m!=='vi'&&m!=='en')m='vi';document.documentElement.dataset.bilingualMode=m;document.documentElement.classList.add('bilingual-mode-'+m);}catch(e){document.documentElement.dataset.bilingualMode='vi';document.documentElement.classList.add('bilingual-mode-vi');}})();`,
    ],
  ],

  transformHtml(code) {
    return code.replace(
      /<meta name="viewport" content="width=device-width,initial-scale=1">/,
      '<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">',
    );
  },

  themeConfig: {
    siteTitle: 'Oxford Public Health Dict',

    search: {
      provider: 'local',
      options: {
        translations: {
          button: {
            buttonText: 'Tìm kiếm',
            buttonAriaLabel: 'Tìm kiếm trong trang',
          },
          modal: {
            noResultsText: 'Không tìm thấy kết quả cho',
            resetButtonTitle: 'Xóa từ khóa',
            footer: {
              selectText: 'Chọn',
              navigateText: 'Di chuyển',
              closeText: 'Đóng',
            },
          },
        },
      },
    },

    nav: [
      { text: bi('Tra từ', 'Lookup'), link: '/' },
      { text: bi('Hướng dẫn', 'Guide'), link: '/guide' },
    ],

    outline: false,

    docFooter: {
      prev: bi('Trang trước', 'Previous'),
      next: bi('Trang tiếp', 'Next'),
    },

    returnToTopLabel: 'Lên đầu trang',
    darkModeSwitchLabel: 'Giao diện',
    lightModeSwitchTitle: 'Chuyển sang giao diện sáng',
    darkModeSwitchTitle: 'Chuyển sang giao diện tối',
  },
});
