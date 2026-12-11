# TARUSHI  /  CUSTOMER ACCOUNTS
Atelier 4.5.0 • tarushi.co.in • shop 78975041709

## Deploy the backend
Deploy the repository root to Vercel, using the Other preset and the default Node runtime. You can import a private repository with the same layout, or open PowerShell in the repository root and run npx vercel. Add SESSION_SECRET in Project Settings > Environment Variables for Production before deploying to production. Generate it locally with
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
Keep this value in Vercel. From the linked folder run npx vercel --prod after saving the variable, or redeploy in Vercel. The public client ID is already in api/account.mjs.

In Vercel Settings > Domains add my.tarushi.co.in. Check that my is unused before adding the DNS record Vercel shows. Keep the apex and www records intact. Wait for HTTPS. The backend exposes /account/* only. Its root may return 404.

## Register the URLs
Shopify Admin > Sales channels > Headless > select the storefront matching the supplied client ID > Customer Account API > Manage. Confirm customer accounts are enabled and the client is Public (web app). Add these entries exactly, keeping unrelated existing entries.

Callback    https://my.tarushi.co.in/account/authorize
JS origin   https://my.tarushi.co.in
Logout      https://tarushi.co.in/

Allow customer profile and address read/write and order read. Save. The backend uses PKCE, Shopify discovery and encrypted HttpOnly cookies. Tokens stay out of storefront JavaScript. Sign-in and the detailed order tracking destination use Shopify-hosted pages. This dashboard session is separate from Liquid's customer object.

## Stage the theme
Use a private working copy of Tarushi’s original Atelier theme export. Copy the assets and snippets folders from shopify/ into their corresponding theme folders. From the theme root run git apply --check /path/to/shopify/atelier.patch and then git apply /path/to/shopify/atelier.patch with the actual path to this patch. Zip the theme contents and upload the ZIP as an unpublished theme in Shopify Online Store > Themes. The previously prepared Tarushi-Atelier.zip already includes these changes. It is based on the supplied 11 December export. Compare any later edits before publishing.
Create a visible blank page under Online Store > Pages titled My account with handle my-account and default page template. If that handle already has content, review it first. Keep the page out of the navigation during testing.
In the theme preview open /pages/my-account. The dashboard renders by handle. The account icon still uses Shopify until Theme settings > Tarushi account > Open custom dashboard from header is enabled.
The API only accepts https://tarushi.co.in as the storefront origin. Use a top-level preview on that hostname. The theme editor iframe and a shopifypreview.com domain can block cookies or API access. If the callback drops the preview, reopen the theme preview on the same store domain in that browser after signing in.

## Test before launch
Use a test customer. Check sign-in by email, refresh, edit a name, create and edit a test address, set a default, delete a non-default address, open an order and tracking, sign out, use Back and confirm data is hidden. Check the menu, search, cart and logo on a phone. Check a second customer in a separate browser for isolation. Do not enter customer data into the Shopify page editor.
After successful checks, enable the header switch in the staged theme, save, review and publish when ready. Disable the switch to restore the previous header action. Republishing the original theme rolls back the template changes. Unpublish the blank page if rolling back.

Local verification used simulated customer responses. Live OAuth, API permissions, Shopify rendering, DNS and deployment require the actual accounts.
