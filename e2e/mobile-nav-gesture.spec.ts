import { expect, test } from '@playwright/test'
import { skipSplash } from './helpers'
import { createMember, expectSignedIn, signInUi } from './supabase'

test.skip(({ isMobile }) => !isMobile, 'Жесты проверяются в мобильном проекте')

test.beforeEach(async ({ page }) => {
  await skipSplash(page)
})

async function dispatchTouchPointer(
  page: import('@playwright/test').Page,
  type: 'pointerdown' | 'pointermove' | 'pointerup' | 'pointercancel',
  x: number,
  y: number,
) {
  await page.evaluate(
    ({ eventType, clientX, clientY }) => {
      const target = document.elementFromPoint(clientX, clientY) ?? window
      target.dispatchEvent(
        new PointerEvent(eventType, {
          bubbles: true,
          cancelable: true,
          pointerId: 7,
          pointerType: 'touch',
          isPrimary: true,
          clientX,
          clientY,
        }),
      )
    },
    { eventType: type, clientX: x, clientY: y },
  )
}

test('мобильное меню следует за пальцем и сохраняет обычное управление', async ({
  page,
}) => {
  const member = await createMember('member')
  await page.goto('./#/login')
  await signInUi(page, member.email)
  await expectSignedIn(page)
  await page.goto('./#/')

  const menuButton = page.getByRole('button', { name: 'Открыть меню' })
  await expect(menuButton).toBeVisible()
  const edge = page.locator('[data-drawer-edge]')
  const edgeBounds = await edge.boundingBox()
  expect(edgeBounds?.y).toBe(0)
  expect(edgeBounds?.height).toBe(page.viewportSize()?.height)
  const swipeY = (page.viewportSize()?.height ?? 844) - 100
  await dispatchTouchPointer(page, 'pointerdown', 8, swipeY)
  await page.waitForTimeout(40)
  await dispatchTouchPointer(page, 'pointermove', 60, swipeY + 2)

  const drawer = page.getByRole('dialog')
  await expect(drawer).toBeVisible()
  const draggingTransform = await drawer.evaluate(
    (element) => getComputedStyle(element).transform,
  )
  expect(draggingTransform).not.toBe('none')
  expect(draggingTransform).not.toBe('matrix(1, 0, 0, 1, 0, 0)')
  const overlayOpacity = Number(
    await drawer.evaluate(
      (element) =>
        getComputedStyle(element.previousElementSibling as HTMLElement).opacity,
    ),
  )
  expect(overlayOpacity).toBeGreaterThan(0)
  expect(overlayOpacity).toBeLessThan(1)

  const firstDragX = Number(
    await drawer.evaluate((element) =>
      element.style.getPropertyValue('--gesture-x').replace('px', ''),
    ),
  )
  await dispatchTouchPointer(page, 'pointermove', 40, swipeY + 2)
  const reversedX = Number(
    await drawer.evaluate((element) =>
      element.style.getPropertyValue('--gesture-x').replace('px', ''),
    ),
  )
  expect(reversedX).toBeLessThan(firstDragX)

  await dispatchTouchPointer(page, 'pointermove', 250, 163)
  await dispatchTouchPointer(page, 'pointerup', 250, 163)
  await expect(drawer).toBeVisible()
  await expect(
    drawer.getByRole('navigation', { name: 'Мобильная навигация' }),
  ).toBeVisible()
  await drawer.getByRole('link', { name: 'Состав' }).evaluate((element) => {
    element.dispatchEvent(
      new MouseEvent('click', { bubbles: true, cancelable: true }),
    )
  })
  await expect(drawer).toBeVisible()
  await expect(page).toHaveURL(/#\/$/)

  await dispatchTouchPointer(page, 'pointerdown', 220, 180)
  await dispatchTouchPointer(page, 'pointermove', 20, 181)
  await dispatchTouchPointer(page, 'pointerup', 20, 181)
  await expect(drawer).toBeHidden()

  await menuButton.click()
  await expect(drawer).toBeVisible()
  await page.mouse.click((page.viewportSize()?.width ?? 412) - 4, 200)
  await expect(drawer).toBeHidden()

  await menuButton.click()
  await expect(drawer).toBeVisible()
  await page.getByRole('button', { name: 'Закрыть меню' }).click()
  await expect(drawer).toBeHidden()
  await menuButton.click()
  await drawer.getByRole('link', { name: 'Состав' }).click()
  await expect(drawer).toBeHidden()
  await expect(page).toHaveURL(/#\/roster(?:\?|$)/)
})

test('вертикальное движение и отменённый жест не открывают меню', async ({
  page,
}) => {
  const member = await createMember('member')
  await page.goto('./#/login')
  await signInUi(page, member.email)
  await expectSignedIn(page)
  await page.goto('./#/')

  await dispatchTouchPointer(page, 'pointerdown', 8, 140)
  await dispatchTouchPointer(page, 'pointermove', 10, 220)
  await dispatchTouchPointer(page, 'pointerup', 10, 220)
  await expect(page.getByRole('dialog')).toHaveCount(0)

  await dispatchTouchPointer(page, 'pointerdown', 8, 140)
  await dispatchTouchPointer(page, 'pointermove', 100, 142)
  const drawer = page.getByRole('dialog')
  await expect(drawer).toBeVisible()
  await dispatchTouchPointer(page, 'pointercancel', 100, 142)
  await expect(drawer).toHaveCount(0)
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true)
})
