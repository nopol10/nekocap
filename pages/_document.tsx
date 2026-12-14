import { createCache, extractStyle, StyleProvider } from "@ant-design/cssinjs";
import { createHash } from "crypto";
import Document, { Head, Html, Main, NextScript } from "next/document";
import { ServerStyleSheet } from "styled-components";
import { colors } from "@/common/colors";

const originOf = (url?: string): string => {
  if (!url) return "";
  try {
    return new URL(url.startsWith("http") ? url : `http://${url}`).origin;
  } catch {
    return "";
  }
};

// The API servers this build is configured to talk to. On nekocap.com these
// are already covered by *.nekocap.com; self-hosted and local test builds
// (see e2e/README.md) point elsewhere and need them allowed explicitly.
const configuredConnectSrc = () =>
  [
    originOf(process.env.NEXT_PUBLIC_PARSE_SERVER_URL),
    originOf(process.env.NEXT_PUBLIC_NEKOCAP_API_URL),
    originOf(process.env.NEXT_PUBLIC_FIREBASE_AUTH_EMULATOR_HOST),
  ]
    .filter(Boolean)
    .join(" ");

// Only set by the end-to-end test stack: the Firebase Auth emulator serves
// the sign-in iframe and popup itself.
const authEmulatorFrameSrc = () =>
  originOf(process.env.NEXT_PUBLIC_FIREBASE_AUTH_EMULATOR_HOST);

const getCSP = (props) => {
  let csp = "";
  csp += `base-uri 'self';`;
  csp += `form-action 'self';`;
  csp += `default-src 'self';`;
  csp += `img-src 'self' https://*.ko-fi.com https://*.youtube.com https://*.vimeocdn.com https://*.vimeo.com https://i.ytimg.com https://*.dmcdn.net https://*.tenor.com data:;`;
  csp += `font-src 'self' https://nekocap.com https://*.nekocap.com data: https://fonts.gstatic.com;`;

  const dailymotionDomains =
    "https://*.dailymotion.com https://*.dmcdn.net https://*.dm-event.net";
  const commonConnectSrc = `${configuredConnectSrc()} cloudflareinsights.com https://www.googleapis.com https://*.google.com/ https://securetoken.googleapis.com/ https://identitytoolkit.googleapis.com/ https://*.googleusercontent.com https://*.noembed.com/ https://noembed.com/ https://*.sentry.io/ https://vimeo.com/ ${dailymotionDomains}`;
  const commonScriptSrc = `ajax.cloudflare.com static.cloudflareinsights.com https://*.google.com/ https://*.ko-fi.com https://*.vimeo.com ${dailymotionDomains}`;
  const commonStyleSrc = "https://*.ko-fi.com";
  const commonFrameSrc = `https://nekocap.com https://nekocap-42.firebaseapp.com https://ko-fi.com/ https://*.vimeo.com/ ${dailymotionDomains} ${authEmulatorFrameSrc()}`;
  const isViewer = props.url?.startsWith("/view/");

  if (process.env.NODE_ENV !== "production") {
    csp += `style-src 'self' https://fonts.googleapis.com ${commonStyleSrc} 'unsafe-inline' data:;`;
    csp += `script-src 'unsafe-eval' 'self' http://www.youtube.com/ ${commonScriptSrc} ${cspHashOf(
      NextScript.getInlineScriptSource(props),
    )};`;
    csp += `connect-src 'self' http://localhost:* https://nekocap.com:* https://*.nekocap.com:* ${commonConnectSrc};`;
    csp += `frame-src 'self' http://www.youtube.com/ http://www.youtube-nocookie.com https://${process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN} ${commonFrameSrc};`;
  } else {
    csp += `script-src 'self'${
      isViewer ? " 'wasm-unsafe-eval'" : ""
    } https://www.youtube.com/ ${commonScriptSrc} ${cspHashOf(
      NextScript.getInlineScriptSource(props),
    )};`;
    csp += `connect-src 'self' https://nekocap.com:* https://*.nekocap.com:* ${commonConnectSrc};`;
    csp += `frame-src 'self' https://www.youtube.com/ https://www.youtube-nocookie.com ${commonFrameSrc};`;
    // TODO: remove unsafe inline and find a better way
    csp += `style-src 'self' https://fonts.googleapis.com ${commonStyleSrc} 'unsafe-inline' data:;`;
  }

  return csp;
};

const cspHashOf = (text) => {
  const hash = createHash("sha256");
  hash.update(text);
  return `'sha256-${hash.digest("base64")}'`;
};
export default class MyDocument extends Document {
  static async getInitialProps(ctx) {
    const cache = createCache();
    const sheet = new ServerStyleSheet();
    const originalRenderPage = ctx.renderPage;
    const url = ctx.req.url;
    try {
      ctx.renderPage = () =>
        originalRenderPage({
          enhanceApp: (App) => (props) =>
            sheet.collectStyles(
              <StyleProvider cache={cache}>
                <App {...props} />
              </StyleProvider>,
            ),
        });

      const initialProps = await Document.getInitialProps(ctx);
      const antdStyles = extractStyle(cache, true);
      return {
        ...initialProps,
        url,
        styles: (
          <>
            {initialProps.styles}
            <style dangerouslySetInnerHTML={{ __html: antdStyles }} />
            {sheet.getStyleElement()}
          </>
        ),
      };
    } finally {
      sheet.seal();
    }
  }

  render(): JSX.Element {
    return (
      <Html>
        <Head>
          <meta
            httpEquiv="Content-Security-Policy"
            content={getCSP(this.props)}
          />
          <meta
            name="keywords"
            content="free,open source,community captions,chrome extension,firefox extension,browser extension,extension,youtube,niconico,vimeo,bilibili,tbs free,tver,video,subtitle,subtitles,caption,captions,caption uploader,subtitles uploader,upload,editor,import,export,srt,sbv,vtt,ass,substation alpha,ssa,advanced substation alpha,advanced subtitles,aegisub,subtitleedit,amara"
          />
          <link rel="manifest" href="/manifest.webmanifest" />
          <link rel="apple-touch-icon" href="/icons/apple-touch-icon.png" />
          <meta name="mobile-web-app-capable" content="yes" />
          <meta name="apple-mobile-web-app-capable" content="yes" />
          <meta name="apple-mobile-web-app-title" content="NekoCap" />
          <meta
            name="apple-mobile-web-app-status-bar-style"
            content="default"
          />
          <meta name="theme-color" content={colors.base} />
          <link rel="preconnect" href="https://fonts.googleapis.com" />
          <link
            rel="preconnect"
            href="https://fonts.gstatic.com"
            crossOrigin={"anonymous"}
          />
          <link
            href="https://fonts.googleapis.com/css2?family=Reddit+Sans:ital,wght@0,200..900;1,200..900&display=swap"
            rel="stylesheet"
          ></link>
        </Head>
        <body dir="auto">
          <Main />
          <NextScript />
        </body>
      </Html>
    );
  }
}
