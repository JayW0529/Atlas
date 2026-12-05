# Atlas · GitHub Pages

这个包适用于 GitHub Pages，初次打开显示 **Demo**。卫星线设置、页面和照片的改动会保存到 GitHub 仓库。

## 发布网站

1. 在 GitHub 上新建一个公开仓库，例如 `atlas`。解压 ZIP，把 **Atlas-GitHub-Pages** 文件夹里的文件和子文件夹上传到仓库根目录，包括 `.nojekyll`、`assets` 和 `data`。上传后，`index.html` 应直接出现在仓库首页。
2. 在仓库里打开 **Settings → Pages**。将 **Source** 设为 **Deploy from a branch**，选 **main** 和 **/(root)**，然后点 **Save**。
3. 发布后，从 **Pages** 设置里打开网站。项目地址通常是 `https://你的用户名.github.io/atlas/`。

## 在线编辑

1. 在 [GitHub 的 Fine-grained tokens 页面](https://github.com/settings/personal-access-tokens) 创建令牌。选择网站所在的仓库，将 **Repository permissions → Contents** 设为 **Read and write**。
2. 打开发布的网站，点右下角 **Settings**，输入令牌并解锁。令牌只在当前页面打开期间使用。刷新后，可以重新输入令牌进入编辑。
3. 在 **Apply to** 选择一条卫星线，可以调整该线的默认大小和转速。点 **Save settings** 保存。使用 **Edit Mode** 编辑页面和照片。
4. 保存会向发布分支提交改动。GitHub Pages 完成新一轮发布后，访客刷新即可看到。可以在仓库的 **Actions** 页面查看发布进度。

## 网站数据

- `data/atlas.json` 存放页面、轨道和设置。升级网页文件时，保留仓库中已保存的这份数据。
- 上传的照片位于 `assets/uploads/`，升级时一并保留。
- 默认的 `github.io` 地址会自动识别所属仓库。使用自定义域名时，在 `github-pages.json` 的 `repository` 里填写 `用户名/仓库名`。发布分支与仓库默认分支不同时，在 `branch` 里填写实际发布分支。
- 把令牌当作密码管理。仅在你自己的已发布站点输入令牌。

[GitHub Pages 发布设置](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site) · [GitHub 访问令牌](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens)
