$ErrorActionPreference = "Stop"

Add-Type -AssemblyName System.Drawing

function New-RoundedRectPath {
  param(
    [float]$X,
    [float]$Y,
    [float]$Width,
    [float]$Height,
    [float]$Radius
  )

  $path = New-Object System.Drawing.Drawing2D.GraphicsPath
  $diameter = $Radius * 2

  $path.AddArc($X, $Y, $diameter, $diameter, 180, 90)
  $path.AddArc($X + $Width - $diameter, $Y, $diameter, $diameter, 270, 90)
  $path.AddArc($X + $Width - $diameter, $Y + $Height - $diameter, $diameter, $diameter, 0, 90)
  $path.AddArc($X, $Y + $Height - $diameter, $diameter, $diameter, 90, 90)
  $path.CloseFigure()

  return $path
}

function New-GensparkSuppressorIcon {
  param(
    [string]$Path,
    [int]$Size
  )

  $bitmap = New-Object System.Drawing.Bitmap -ArgumentList $Size, $Size
  $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
  $graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $graphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $graphics.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality

  $background = New-RoundedRectPath -X 0 -Y 0 -Width ($Size - 1) -Height ($Size - 1) -Radius ([Math]::Max(3, [float]($Size * 0.22)))
  $backgroundBrush = New-Object System.Drawing.Drawing2D.LinearGradientBrush -ArgumentList `
    (New-Object System.Drawing.Rectangle -ArgumentList 0, 0, $Size, $Size), `
    ([System.Drawing.Color]::FromArgb(15, 23, 42)), `
    ([System.Drawing.Color]::FromArgb(29, 78, 216)), `
    45
  $graphics.FillPath($backgroundBrush, $background)

  $leftTab = New-RoundedRectPath -X ([float]($Size * 0.14)) -Y ([float]($Size * 0.23)) -Width ([float]($Size * 0.36)) -Height ([float]($Size * 0.42)) -Radius ([float]($Size * 0.08))
  $leftTabBrush = New-Object System.Drawing.SolidBrush -ArgumentList ([System.Drawing.Color]::FromArgb(255, 255, 255, 255))
  $leftTabPen = New-Object System.Drawing.Pen -ArgumentList ([System.Drawing.Color]::FromArgb(191, 219, 254)), ([float]([Math]::Max(1.3, $Size * 0.018)))
  $graphics.FillPath($leftTabBrush, $leftTab)
  $graphics.DrawPath($leftTabPen, $leftTab)

  $rightTab = New-RoundedRectPath -X ([float]($Size * 0.30)) -Y ([float]($Size * 0.18)) -Width ([float]($Size * 0.38)) -Height ([float]($Size * 0.46)) -Radius ([float]($Size * 0.08))
  $rightTabBrush = New-Object System.Drawing.SolidBrush -ArgumentList ([System.Drawing.Color]::FromArgb(235, 245, 255))
  $rightTabPen = New-Object System.Drawing.Pen -ArgumentList ([System.Drawing.Color]::FromArgb(147, 197, 253)), ([float]([Math]::Max(1.5, $Size * 0.02)))
  $graphics.FillPath($rightTabBrush, $rightTab)
  $graphics.DrawPath($rightTabPen, $rightTab)

  $sparkBrush = New-Object System.Drawing.SolidBrush -ArgumentList ([System.Drawing.Color]::FromArgb(249, 115, 22))
  $sparkPoints = New-Object 'System.Drawing.PointF[]' 4
  $sparkPoints[0] = New-Object System.Drawing.PointF -ArgumentList ([float]($Size * 0.52)), ([float]($Size * 0.25))
  $sparkPoints[1] = New-Object System.Drawing.PointF -ArgumentList ([float]($Size * 0.58)), ([float]($Size * 0.38))
  $sparkPoints[2] = New-Object System.Drawing.PointF -ArgumentList ([float]($Size * 0.71)), ([float]($Size * 0.44))
  $sparkPoints[3] = New-Object System.Drawing.PointF -ArgumentList ([float]($Size * 0.59)), ([float]($Size * 0.48))
  $graphics.FillPolygon($sparkBrush, $sparkPoints)

  $routePen = New-Object System.Drawing.Pen -ArgumentList ([System.Drawing.Color]::FromArgb(16, 185, 129)), ([float]([Math]::Max(2.2, $Size * 0.06)))
  $routePen.StartCap = [System.Drawing.Drawing2D.LineCap]::Round
  $routePen.EndCap = [System.Drawing.Drawing2D.LineCap]::Round
  $routePen.LineJoin = [System.Drawing.Drawing2D.LineJoin]::Round
  $routePoints = New-Object 'System.Drawing.PointF[]' 3
  $routePoints[0] = New-Object System.Drawing.PointF -ArgumentList ([float]($Size * 0.26)), ([float]($Size * 0.74))
  $routePoints[1] = New-Object System.Drawing.PointF -ArgumentList ([float]($Size * 0.46)), ([float]($Size * 0.74))
  $routePoints[2] = New-Object System.Drawing.PointF -ArgumentList ([float]($Size * 0.66)), ([float]($Size * 0.61))
  $graphics.DrawLines($routePen, $routePoints)

  $arrowBrush = New-Object System.Drawing.SolidBrush -ArgumentList ([System.Drawing.Color]::FromArgb(16, 185, 129))
  $arrowPoints = New-Object 'System.Drawing.PointF[]' 3
  $arrowPoints[0] = New-Object System.Drawing.PointF -ArgumentList ([float]($Size * 0.60)), ([float]($Size * 0.53))
  $arrowPoints[1] = New-Object System.Drawing.PointF -ArgumentList ([float]($Size * 0.78)), ([float]($Size * 0.58))
  $arrowPoints[2] = New-Object System.Drawing.PointF -ArgumentList ([float]($Size * 0.67)), ([float]($Size * 0.69))
  $graphics.FillPolygon($arrowBrush, $arrowPoints)

  $badgeBrush = New-Object System.Drawing.SolidBrush -ArgumentList ([System.Drawing.Color]::FromArgb(239, 68, 68))
  $graphics.FillEllipse($badgeBrush, [float]($Size * 0.70), [float]($Size * 0.14), [float]($Size * 0.15), [float]($Size * 0.15))
  $minusBrush = New-Object System.Drawing.SolidBrush -ArgumentList ([System.Drawing.Color]::White)
  $graphics.FillRectangle($minusBrush, [float]($Size * 0.73), [float]($Size * 0.205), [float]($Size * 0.09), [float]([Math]::Max(2, $Size * 0.02)))

  $bitmap.Save($Path, [System.Drawing.Imaging.ImageFormat]::Png)

  $minusBrush.Dispose()
  $badgeBrush.Dispose()
  $arrowBrush.Dispose()
  $routePen.Dispose()
  $sparkBrush.Dispose()
  $rightTabPen.Dispose()
  $rightTabBrush.Dispose()
  $rightTab.Dispose()
  $leftTabPen.Dispose()
  $leftTabBrush.Dispose()
  $leftTab.Dispose()
  $backgroundBrush.Dispose()
  $background.Dispose()
  $graphics.Dispose()
  $bitmap.Dispose()
}

New-GensparkSuppressorIcon -Path "icon16.png" -Size 16
New-GensparkSuppressorIcon -Path "icon48.png" -Size 48
New-GensparkSuppressorIcon -Path "icon128.png" -Size 128
