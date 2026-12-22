/**
 * Common names the spelling checker leaves alone: first and last names, cities, brands, apps and
 * AI tools, and the well-known people of market history. The English word list holds none of them,
 * and a name one letter from a word ("steven", "claude", "reuters") was written into that word.
 *
 * A name here is known (never underlined), never changed as he types and never offered as a
 * correction. Organize gives it its capitals ("told tyler" -> "told Tyler") unless the lower-case
 * spelling is an English word too (mark, grace, hunter, target): those are the word list's, and
 * stay as typed. A name one slip from a core trading word (marco / macro, trent / trend) is not on
 * the name's side: see `isDoubtfulName`.
 *
 * The list is generic, put together from the most common American names, the biggest cities and
 * household brands. Never add anyone or anything from somebody's notes: his own names go into his
 * own dictionary (right-click, "Add to dictionary").
 */
import { editDistance } from './dictionary'
import { TRADING_WORDS } from './tradingTerms'

const FIRST_NAMES = `
Aaron Abby Abigail Adam Addison Adrian Adriana Aidan Aiden Alan Alana Albert Alberto Alec Alejandra Alejandro Alex Alexa Alexander
Alexandra Alexandria Alexia Alexis Alfred Ali Alice Alicia Alina Alison Allan Allison Allyson Alyssa Amanda Amari Amber Amelia Amir Amy Ana Andre
Andrea Andres Andrew Andy Angel Angela Angelica Angelina Angelo Angie Anita Ann Anna Anne Annette Annie Anthony Antonio April Aria Ariana
Ariel Armando Arnold Arthur Arturo Arya Asher Ashley Ashton Aubrey Audrey August Austin Ava Avery Ayden Barbara Barry Beatrice Beau Becky Bella Ben
Benjamin Bennett Bernard Bernice Beth Bethany Betty Beverly Bianca Bill Billy Blake Bob Bobby Bonnie Brad Braden Bradley Brady Brandi Brandon
Braxton Brayden Brenda Brendan Brennan Brent Brett Brian Briana Brianna Bridget Brittany Brody Brooke Brooks Bruce Bruno Bryan Bryant Bryce
Bryson Byron Caden Caitlin Caleb Calvin Cameron Camila Camille Candice Cara Carl Carla Carlos Carly Carmen Carol Caroline Carolyn Carrie
Carson Carter Casey Cassandra Cassidy Catherine Cathy Cayden Cecilia Cedric Celeste Cesar Chad Charlene Charles Charlie Charlotte Chelsea Cheryl
Chris Christian Christina Christine Christopher Christy Cindy Claire Clara Clarence Clark Claudia Clayton Clifford Clinton Clyde Cody Colby Cole Colette Colin
Colleen Collin Colton Connie Connor Conor Cooper Corey Cory Courtney Craig Cristian Cristina Crystal Curtis Cynthia Daisy Dakota Dale Dallas
Dalton Damian Damien Damon Dan Dana Daniel Daniela Danielle Danny Dante Darius Darlene Darrell Darren Darryl Dave David Dawson Dean Deanna Debbie
Deborah Debra Declan Delilah Denise Dennis Derek Derrick Desiree Destiny Devin Devon Diana Diane Diego Dillon Dominic Dominick Dominique Don Donald
Donna Donovan Doris Dorothy Doug Douglas Drew Duane Dustin Dwayne Dwight Dylan Earl Easton Eddie Edgar Edith Eduardo Edward Edwin Eileen Elaine
Eleanor Elena Eli Eliana Elias Elijah Elise Elizabeth Ella Ellen Ellie Elliot Elliott Emanuel Emerson Emilia Emily Emma Emmanuel Emmett Enrique Eric Erica
Erick Erik Erika Erin Ernest Esmeralda Esteban Esther Ethan Eugene Eva Evan Evelyn Everett Ezekiel Ezra Fabian Faith Felicia Felipe Felix Fernando
Finley Finn Fiona Florence Frances Francesca Francis Francisco Franklin Fred Frederick Gabriel Gabriela Gabriella Gabrielle Gage Garrett Gary Gavin
Gemma Genesis Geoffrey George Gerald Gerard Gianna Gilbert Gina Giovanni Gladys Glen Glenn Gloria Gordon Graham Grayson Greg Gregory Greyson Griffin
Guillermo Gunner Gustavo Hailey Haley Hannah Harley Harold Harper Harrison Harry Harvey Hayden Heather Hector Heidi Helen Henry Herbert Herman Holden Hudson Hugo
Ian Irene Iris Isaac Isabel Isabella Isabelle Isaiah Israel Ivan Jace Jackie Jackson Jacob Jacqueline Jaden Jaime Jake Jamal James Jamie Jan Jane Janet Janice
Jared Jasmine Jason Jasper Javier Jax Jaxon Jaxson Jay Jayce Jayden Jayla Jean Jeff Jeffery Jeffrey Jen Jenna Jennifer Jenny Jeremiah Jeremy Jermaine Jerome Jerry
Jesse Jessica Jesus Jill Jim Jimmy Joan Joann Joanna Joanne Jocelyn Joe Joel Joey John Johnathan Johnny Jon Jonah Jonathan Jordan Jordyn Jorge Jose Joseph Josephine
Josh Joshua Josiah Joyce Juan Juanita Judith Julia Julian Juliana Julie Juliet Julio Julius Justin Kaden Kai Kaitlin Kaitlyn Kaleb Kara Karen Karina Karl Karson
Karla Kate Katelyn Katherine Kathleen Kathryn Kathy Katie Katrina Kayden Kayla Kaylee Keegan Keith Kellen Kelley Kelly Kelsey Kelvin Ken Kendall Kendra Kendrick
Kenneth Kenny Kenzie Kerry Khalil Kiara Kieran Kim Kimberly Kingston Kinsley Kobe Kolton Krista Kristen Kristi Kristin Kristina Kristy Kurt Kyla Kyle Kyler Kylie Lacey
Landon Larry Laura Lauren Laurie Lawrence Layla Leah Leila Leo Leon Leona Leonard Leonardo Leroy Leslie Lester Levi Lewis Liam Lillian Lilly Lily Lincoln Linda Lindsay
Lindsey Lisa Liz Lloyd Logan Lois Lonnie Lorenzo Loretta Lori Lorraine Louis Louise Luca Lucas Lucia Lucille Lucy Luis Lukas Luke Luna Luther Lydia Lynn Mackenzie Maddox
Madeline Madelyn Madison Maggie Makayla Malachi Malcolm Malik Mallory Manuel Marc Marcia Marco Marcos Marcus Margaret Maria Marian Marianne Marie Marilyn Mario Marissa
Marjorie Marlene Marsha Marshall Martha Martin Marvin Mary Mason Mateo Mathew Matt Matthew Maureen Maurice Maverick Max Maxwell Maya Mckenzie Megan Meghan Melanie Melinda Melissa Melody
Melvin Mercedes Meredith Mia Micah Michael Michaela Micheal Michele Michelle Miguel Mike Mila Miles Mindy Miranda Misty Mitch Mitchell Mohamed Mohammed Moises Molly Monica Monique
Morgan Moses Muhammad Myles Nadia Nancy Naomi Natalia Natalie Natasha Nate Nathan Nathaniel Neil Nelson Nevaeh Nicholas Nichole Nick Nicolas Nicole Nikki Nina Noah Noel Nolan Nora
Norma Norman Oliver Olivia Omar Orlando Oscar Owen Pablo Paige Paisley Pamela Parker Patricia Patrick Paul Paula Pauline Paxton Payton Pedro Peggy Penelope Perry Pete Peter Peyton
Phil Philip Phillip Phoebe Phyllis Pierce Presley Preston Priscilla Quentin Quincy Quinn Rachael Rachel Rafael Ralph Ramon Randall Randy Raquel Raul Raymond Reagan Rebecca Reese Regina
Reginald Reid Renee Rhett Rhonda Ricardo Richard Rick Ricky Riley Rita Robert Roberta Roberto Robin Robyn Rocco Rodney Rodrigo Roger Roland Roman Ronald Ronnie Rosa Rosalie Rosemary
Rowan Roy Ruben Ruby Rudy Russell Ruth Ryan Ryder Ryker Rylan Sabrina Sadie Sally Sam Samantha Samuel Sandra Sandy Santiago Sara Sarah Savannah Sawyer Scarlett Scott Sean Sebastian Serena
Sergio Seth Shane Shannon Shari Sharon Shaun Shawn Sheila Shelby Sheldon Shelly Sheri Sherry Sheryl Shirley Sidney Sienna Sierra Silas Simon Skylar Skyler Sofia Sonia Sophia Sophie Spencer
Stacey Stacy Stanley Stefan Stella Stephanie Stephen Steve Steven Stewart Stuart Sue Summer Susan Suzanne Sydney Sylvia Tabitha Tamara Tammy Tanner Tanya Tara Tasha Tatum Taylor Ted
Terence Teresa Terrance Terrence Terri Terry Tessa Thaddeus Theodore Theresa Thomas Tiffany Tim Timothy Tina Tobias Toby Todd Tom Tommy Toni Tony Tonya Tracey Traci Tracy Travis Trent Trenton Trevor
Tricia Trinity Tristan Troy Tucker Ty Tyler Tyrone Tyson Valentina Valerie Vanessa Vera Vernon Veronica Vicki Vickie Victor Victoria Vincent Violet Virginia Vivian Walter Wanda Warren
Wayne Wendy Wesley Weston Whitney Wilbur Willard William Willie Willow Wilson Winston Wyatt Xander Xavier Yolanda Yvette Yvonne Zach Zachary Zack Zander Zane Zayden Zoe Zoey
Grady Jude Judy Kash Knox Lexi Lila Lyla Mabel Macy Maddie Nash Orion Remington Rhys Sloane Tate Theo Titus Zion Casper Maddy Mikey Joanie Lainey Everly Aurelia Hazel Isla Nora Ruthie Winnie
`

const LAST_NAMES = `
Acosta Adams Aguilar Aguirre Alexander Allen Allison Alvarado Alvarez Anderson Andrews Armstrong Arnold Atkins Austin Avila Bailey Baldwin Ballard Banks Barnett Barrett Barton Bates Beck Becker
Benson Berry Bishop Blair Blake Bowen Bowman Boyd Bradford Brennan Brewer Briggs Brooks Brown Bryant Burgess Burke Burnett Burton Bush Butler Byrd Cabrera Caldwell Calderon Campbell Campos Cannon Carlson
Carpenter Carrillo Carroll Castaneda Castillo Castro Cervantes Chambers Chandler Chapman Chavez Chen Cohen Coleman Collins Combs Contreras Cortez Cox Crawford Cruz Cummings Cunningham Curry Daniels Davidson Davis
Dawson Delacruz Delgado Deleon Diaz Dixon Dominguez Dougherty Duarte Dunn Duran Edwards Ellis Elliott Erickson Espinoza Estrada Evans Farrell Ferguson Fernandez Figueroa Fitzgerald Fleming Fletcher Flores Flynn Fowler
Franco Franklin Frazier Freeman Fuentes Fuller Gallagher Gallegos Garcia Gardner Garner Garrison Garza Gibbs Gibson Gilbert Glover Gomez Gonzales Gonzalez Goodman Goodwin Gordon Grant Graves Greene Gregory Griffin
Griffith Guerra Guerrero Gutierrez Guzman Hamilton Hammond Hampton Hanson Hardy Harmon Harper Harris Harrison Hawkins Haynes Henderson Henry Hernandez Herrera Hicks Higgins Hines Hodges Hoffman Hogan Holland Holloway
Holmes Holt Hopkins Horton Houston Howard Howell Hubbard Hudson Huff Hughes Ingram Jackson Jacobs Jefferson Jenkins Jennings Jensen Jimenez Johnson Johnston Jones Juarez Keller Kelley Kennedy Khan Kirby Klein Knapp
Lambert Lara Larson Leblanc Leonard Lewis Lindsey Logan Lopez Lozano Lucero Lyons Mack Macias Maldonado Manning Marquez Marshall Martinez Mathews Matthews Maxwell Mcbride Mccarthy Mccormick Mccoy Mcdaniel
Mcdonald Mcgee Mcguire Mckinney Mclaughlin Medina Mejia Mendez Mendoza Mercado Meyer Meyers Michael Miles Miller Miranda Mitchell Montgomery Montoya Morales Moran Moreno Morris Morrison Morton Mueller Mullins Munoz
Murphy Murray Myers Navarro Neal Newman Newton Nguyen Nichols Norris Norton Nunez Obrien Ochoa Oconnor Oliver Olsen Olson Oneal Orozco Ortega Ortiz Osborne Owens Pacheco Padilla Palmer Parks Parsons Patel
Patrick Patterson Patton Paul Payne Pearson Pena Perez Perkins Perry Peters Petersen Peterson Phelps Phillips Pineda Porter Potter Powers Quintero Ramirez Ramos Ramsey Randolph Reeves Reyes Reynolds Rhodes
Richards Richardson Riggs Rios Rivas Rivera Robbins Roberson Roberts Robertson Robinson Robles Rocha Rodgers Rodriguez Rogers Rojas Romero Rosales Rosario Ross Rubio Ruiz Russo Salas Salazar Salinas Sanchez Sanders
Sandoval Santiago Santos Saunders Schmidt Schneider Schroeder Schultz Schwartz Serrano Sharp Shaw Shelton Sherman Silva Simmons Simpson Sims Singh Smith Snyder Solis Soto Spencer Stephens Stevens Stevenson Stewart Stokes
Strickland Suarez Sullivan Sutton Swanson Thompson Thornton Todd Torres Townsend Tran Trevino Trujillo Tyler Underwood Valdez Valencia Valentine Vargas Vasquez Vaughn Vazquez Vega Velasquez Velez Villa Villanueva Villarreal
Wagner Wallace Walsh Walters Walton Watkins Watson Weaver Webb Weber Webster Welch Wheeler Whitaker Wiggins Wilkerson Wilkins Wilkinson Williams Williamson Willis Wilson Wolfe Wong Yang Yates Zamora Zimmerman
Barnes Carr Duncan Hansen Hayes Lawson Moore Raschke Reilly Riordan Sinclair Sorensen Tanaka Kowalski Novak Kaminski
`

const PLACES = `
Alabama Albany Albuquerque Alaska Anaheim Arizona Arkansas Arlington Atlanta Aurora Bakersfield Baltimore Boston Brooklyn Buffalo California Carolina Cincinnati Cleveland Colorado Connecticut Dallas Delaware
Denver Detroit Evanston Florida Fresno Georgia Hawaii Honolulu Houston Idaho Illinois Indiana Indianapolis Iowa Jacksonville Joliet Kansas Kentucky Louisiana Louisville Madison Maine Manhattan Maryland Massachusetts Memphis Miami
Michigan Milwaukee Minneapolis Minnesota Mississippi Missouri Montana Montreal Naperville Nashville Nebraska Nevada Oakland Ohio Oklahoma Omaha Oregon Orlando Pennsylvania Philadelphia Philly Phoenix Pittsburgh Portland Raleigh
Rockford Sacramento Seattle Schaumburg Scottsdale Tampa Tennessee Texas Toledo Toronto Tucson Tulsa Utah Vancouver Vegas Vermont Virginia Wisconsin Wyoming
Africa Amsterdam Argentina Athens Austria Bangkok Barcelona Beijing Belgium Berlin Brazil Colombia Copenhagen Cuba Denmark Dubai Dublin Edinburgh Egypt Finland France Geneva Greece Hungary Iceland India Indonesia Iran Iraq Ireland Israel
Istanbul Italy Jamaica Korea Lisbon Madrid Malaysia Manchester Melbourne Mexico Milan Moscow Mumbai Munich Nigeria Norway Oslo Pakistan Paris Philippines Poland Portugal Prague Qatar Rome Russia Russian Ukraine Ukrainian Shanghai Singapore
Spain Stockholm Sweden Switzerland Taiwan Thailand Vienna Vietnam Zurich
`

const BRANDS = `
ChatGPT Claude Gemini OpenAI Anthropic Copilot Grok Perplexity Midjourney DeepSeek Mistral Siri Alexa Cortana
Spotify Netflix Hulu Snapchat Telegram WhatsApp Facebook LinkedIn Pinterest Substack Patreon Shopify Wikipedia GitHub Notion Obsidian Evernote Dropbox Gmail Yahoo Bing Firefox Safari Chromebook AirPods Airbnb
Nvidia Microsoft Tesla Amazon Boeing Qualcomm Broadcom Oracle Netgear Logitech Lenovo Samsung Sony Nintendo Xbox PlayStation Fortnite Minecraft Roblox
Venmo Zelle CashApp eTrade PayPal Robinhood Coinbase Binance Kraken Fidelity Vanguard BlackRock Citadel Goldman Sachs JPMorgan Citi Citigroup Amex Mastercard eToro Tastytrade Thinkorswim NinjaTrader SierraChart TrendSpider Exocharts Jigsaw
Benzinga Bloomberg Reuters CNBC ForexFactory FinancialJuice ZeroHedge MarketWatch Barrons Edgewonk TraderSync TakeProfitTrader MyFundedFutures FundedNext UMich
Starbucks Chipotle McDonalds Wendys Popeyes Dunkin Costco Walmart Walgreens Uber UberEats Lyft DoorDash Grubhub Instacart Ikea Etsy eBay Nike Adidas Puma Reebok Rolex Gucci Lululemon
Toyota Honda Nissan Hyundai Kia Lexus BMW Audi Porsche Corvette Camaro Chevy Chevrolet Dodge Subaru Volkswagen Volvo Ferrari Lamborghini Lambo Maserati Bentley
Gatorade Powerade Redbull Celsius Doritos Oreo Tylenol Advil Adderall Vyvanse Xanax Zyn
Netanyahu Obama Biden Trump Putin Zelensky Lagarde Bernanke Greenspan Volcker Warsh Bessent Buffett Munger Soros Dalio Livermore Wyckoff Gann Fibonacci Elliott Druckenmiller Tudor Simons Minervini Darvas Steenbarger Keynes
Bears Cubs Bulls Blackhawks Packers Yankees Dodgers Lakers Celtics Broncos Raiders Steelers Wrigley
`

/** Every name by its lower-case spelling, as it is written. The first spelling of one wins. */
export const KNOWN_NAMES: ReadonlyMap<string, string> = (() => {
  const map = new Map<string, string>()
  for (const list of [BRANDS, FIRST_NAMES, LAST_NAMES, PLACES]) {
    for (const name of list.trim().split(/\s+/)) if (!map.has(name.toLowerCase())) map.set(name.toLowerCase(), name)
  }
  // "Mcdonald" the person and "McDonalds" the place: the capital inside is the usual one.
  for (const [key, name] of map) if (/^Mc[a-z]{3}/.test(name)) map.set(key, `Mc${name.charAt(2).toUpperCase()}${name.slice(3)}`)
  return map
})()

const doubtful = new Map<string, boolean>()

/**
 * A name that is one slip from a core trading word: "marco" for macro, "trent" for trend. In a
 * trading note it is that word as often as the name, so nothing is decided for him: it is
 * underlined, the menu offers the trading word, and neither autocorrect nor Organize touches it.
 */
export function isDoubtfulName(lower: string): boolean {
  const known = doubtful.get(lower)
  if (known !== undefined) return known
  const near = lower.length >= 4 && TRADING_WORDS.some((word) => word.charAt(0) === lower.charAt(0) && Math.abs(word.length - lower.length) <= 1 && editDistance(lower, word) === 1)
  doubtful.set(lower, near)
  return near
}
